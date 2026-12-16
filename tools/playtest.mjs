// Excavate's play-test sweep (Lane U): plays the game the way a parent and the twins would, headless, and logs what
// would look wrong to a child watching. Every machine is picked and given 2 or 3 painted patches in a row (its own job,
// the way a finger paints them: input.js machineUp), near and far, then the day runs and each machine is watched:
//   stuck     a drive under way (steps or a long trip) that moved under 0.3 m in 4 s, seconds of it
//   spin      turning on the spot: over 4 rad of turning in 4 s while it moved under 0.6 m
//   sink      the body below the ground under it, deeper than it sat at the start (metres)
//   idle      orders waiting (or a patch to drive to) but no steps and no trip, seconds of it
//   dropped   a painted patch faded with under half of it worked (the work was dropped)
//   overlap   two machines' bodies (their discs) inside each other, deepest (metres)
//   frame     headless frame time: median, p99, worst, and frames over 50 ms (a spike a child would see as a stutter)
// It edits nothing in the game. Usage (from the game's folder):
//   node tools/world/harness.mjs tools/playtest.mjs <sandbox|preserve> [seed] [secs]
//   SEASON=winter (the preserve's default here), JSON=<file> writes the rows, VERBOSE=1 prints every machine
//   NORDERS=n gives every machine n patches, GRAINS=mpm turns on the particle sand, FT=<file> writes every frame's time
//   (the row 76 stress scene, tools/stress.mjs)
import { boot } from './boot.mjs';
import fs from 'fs';
const MODE = process.argv[2] || 'sandbox', seed = +(process.argv[3] || 1), SECS = +(process.argv[4] || 150);
const pre = MODE === 'preserve', SEASON = process.env.SEASON || (pre ? 'winter' : '');
const q = `?${pre ? 'preserve=1&' : ''}skip=1&seed=${seed}${SEASON ? '&season=' + SEASON : ''}${process.env.GRAINS ? '&grains=' + process.env.GRAINS : ''}`;
const { X, frame, run } = await boot(q, { fixedDice: seed * 7919 + 12345 });
const S = X.sand, I = X.input, P = I.marker.paint;
let dice = seed * 2654435761 >>> 0;
const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const V = X.excavator.root.position.constructor;
const G = S.ground, g = {};
const land = (x, z) => { if (!G) return S.inside(x, z, 1); G.at(x, z, g); return g.on !== false && (g.water || 0) < 0.05 && (g.slope || 0) < 0.6; };
const fleet = X.fleet.filter((m) => m.root);
const busy = [];
const clear = (x, z, r) => !fleet.some((o) => Math.hypot(o.root.position.x - x, o.root.position.z - z) < r + 3) && !busy.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + r + 1);

// where a patch goes: in the sandbox, anywhere in the sand; on the preserve, one near the machine and the rest anywhere
// on the map's land (or, for the tree cutter and the rock breaker, on trees and rocks)
const flora = (kind) => { const k = G && G.flora && G.flora.kinds && G.flora.kinds[kind]; const it = k && k.items; const o = []; if (it) for (let i = 0; i < it.n; i++) if (it.alive[i]) o.push({ x: it.x[i], z: it.z[i] }); return o; };
const trees = pre ? [...flora('pine'), ...flora('tree'), ...flora('birch'), ...flora('oak')] : [];
const rocks = pre ? flora('boulder') : [];
function spot(m, k) {
  const p = m.root.position, B = pre ? 70 : S.bound || S.size / 2 - 2;
  const pool = m.kind === 'feller' ? trees : m.kind === 'rockbreaker' ? rocks : null;
  for (let t = 0; t < 400; t++) {
    let x, z;
    if (pool && pool.length) { const o = pool[(rnd() * pool.length) | 0]; x = o.x; z = o.z; if (k === 0 && Math.hypot(x - p.x, z - p.z) > 30 && t < 300) continue; }
    else if (pre && k === 0) { const a = rnd() * 6.283, d = 8 + rnd() * 10; x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d; }
    else if (pre) { x = (rnd() * 2 - 1) * B; z = (rnd() * 2 - 1) * B; }
    else { const h = (S.size / 2) - 3; x = (rnd() * 2 - 1) * h; z = (rnd() * 2 - 1) * h; }
    if (Math.abs(x) > (pre ? 74 : 1e9)) continue;
    if (!pool && pre && !land(x, z)) continue;
    if (!pre && !S.inside(x, z, 2)) continue;
    if (!pool && !clear(x, z, 3)) continue;
    return { x, z };
  }
  return null;
}
// paint one stroke the way a finger does (paint.js begin/to/end, then input.js machineUp's order)
const regs = [];
function paint(m, c, k) {
  const a = rnd() * Math.PI, L = 2.5 + rnd() * 3, r = 1.2 + rnd() * 0.6;
  const x0 = c.x - Math.cos(a) * L / 2, z0 = c.z - Math.sin(a) * L / 2;
  P.begin({ x: x0, z: z0 }, r, I.judgeFor(m));
  for (let i = 1; i <= 8; i++) P.to({ x: x0 + Math.cos(a) * L * i / 8, z: z0 + Math.sin(a) * L * i / 8 });
  const s = P.end();
  if (s.region.judge) { const no = s.region.splitBad(); if (no) P.drop(no); if (!s.region.count) return { k, x: c.x, z: c.z, how: 'nope (nothing it can work)' }; }
  if (I.stampLevel) I.stampLevel(m, s.region);
  const reg = s.region, rec = { m, reg, k, x: c.x, z: c.z, n: reg.count, how: '', dropT: null, dropFrac: null, t0: T, spot: false, near: Infinity };
  const fin = reg.finishAll.bind(reg);
  reg.finishAll = () => { if (rec.dropT === null) { if (process.env.TRACEFIN) console.log(`finishAll ${m.label} patch ${k + 1} at ${T.toFixed(1)} s (order at ${rec.t0.toFixed(1)}): ` + new Error().stack.split('\n').slice(2, 7).map((l) => l.trim().replace(/file:\/\/\S*\/src\//, '')).join(' < ')); if (T - rec.t0 < 0.5) rec.spot = true; rec.dropT = T; rec.dropFrac = frac(reg); } return fin(); };
  const go = () => I.areaOrder(m, reg);
  const later = !!(I.queueArea && !I.dropLit(m) && I.queueArea(m, reg, go));
  const far = later || !!(!I.dropLit(m) && I.hooks.areaTrip && I.hooks.areaTrip(m, reg, go));
  rec.how = later ? 'later' : far ? 'trip' : go() ? 'ok' : 'refused';
  if (rec.how === 'refused') P.drop(reg);
  busy.push({ x: c.x, z: c.z, r: L / 2 + r });
  regs.push(rec);
  return rec;
}
const frac = (reg) => { let d = 0; for (const c of reg.list) if (reg.want[c] === 0) d++; return reg.list.length ? d / reg.list.length : 1; };

if (process.env.TRACEJOB) for (const m of fleet) if (m.endJob) { const e0 = m.endJob.bind(m); m.endJob = () => { if (m.job) console.log(`endJob ${m.label} at ${T.toFixed(1)} s state ${m.state} job ${m.job.kind} parked ${m.parked} ${m.parkWanted}: ` + new Error().stack.split('\n').slice(2, 6).map((l) => l.trim().replace(/file:\/\/\S*\/src\//, '')).join(' < ')); return e0(); }; }
// the orders: each machine picked in turn, 2 or 3 patches (the crane: 2 or 3 swings), a few seconds apart as a parent would
let T = 0;
const W = {};
const orders = [];
for (const m of fleet) {
  const n0 = 2 + (rnd() < 0.5 ? 1 : 0), n = process.env.NORDERS ? +process.env.NORDERS : n0;   // NORDERS: the stress scene (row 76) gives every machine the same count
  X.select(m); run(0.2); T += 0.2;
  for (let k = 0; k < n; k++) {
    const c = spot(m, k);
    if (!c) { orders.push({ m, k, how: 'no spot' }); continue; }
    if (m.kind === 'crane') { const ok = m.command(new V(c.x, S.heightAt(c.x, c.z), c.z)); orders.push({ m, k, x: c.x, z: c.z, how: ok ? 'swing' : 'refused' }); }
    else orders.push(paint(m, c, k));
    run(0.4); T += 0.4;
  }
}
X.select(null);

// watch
const st = new Map();
for (const m of fleet) {
  const p = m.root.position;
  st.set(m, { hist: [], paused: 0, pausedAt: null, stuck: 0, spin: 0, spinAt: null, sink: 0, sinkAt: null, base: S.heightAt(p.x, p.z) - p.y, idle: 0, idleNow: 0, stuckNow: 0, stuckAt: null, idleAt: null, nan: false, overlap: 0, overlapWith: '', overlapAt: null, moved: 0, last: { x: p.x, z: p.z } });
}
const trav = X.preserve && X.preserve.travel;
const drivingOf = (m) => !!((m.steps && m.steps[0] && m.steps[0].k === 'drive') || (trav && trav.driving(m)));
const ft = [];
const dt = 1 / 60;
const N = Math.round(SECS * 60);
for (let f = 0; f < N; f++) {
  const t0 = process.hrtime.bigint();
  frame();
  ft.push(Number(process.hrtime.bigint() - t0) / 1e6);
  T += dt;
  if (f % 6) continue;
  const D = dt * 6;
  for (const m of fleet) {
    const s = st.get(m), p = m.root.position, h = m.root.rotation.y;
    if (!Number.isFinite(p.x + p.y + p.z)) { s.nan = true; continue; }
    s.moved += Math.hypot(p.x - s.last.x, p.z - s.last.z); s.last = { x: p.x, z: p.z };
    s.hist.push({ t: T, x: p.x, z: p.z, h });
    while (s.hist.length && s.hist[0].t < T - 4) s.hist.shift();
    const h0 = s.hist[0], span = T - h0.t, disp = Math.hypot(p.x - h0.x, p.z - h0.z);
    let turn = 0; for (let i = 1; i < s.hist.length; i++) { let d = s.hist[i].h - s.hist[i - 1].h; d = Math.atan2(Math.sin(d), Math.cos(d)); turn += Math.abs(d); }
    const drv = drivingOf(m);
    const out = pre && !S.inside(p.x, p.z, 0) && !(trav && trav.driving(m));   // beyond the sim window, not on a long drive: it waits there by design (preserve.js OUT)
    if (out && drv && span > 3.9 && disp < 0.3) { s.paused += D; if (!s.pausedAt) s.pausedAt = { t: T, x: p.x, z: p.z }; }
    else if (drv && span > 3.9 && disp < 0.3) { s.stuck += D; s.stuckNow += D; if (s.stuckNow > 4 && !s.stuckAt) s.stuckAt = { t: T, x: p.x, z: p.z, step: m.steps && m.steps[0] && m.steps[0].k }; } else s.stuckNow = 0;
    if (span > 3.9 && turn > 4 && disp < 0.6) { s.spin += D; if (!s.spinAt) s.spinAt = { t: T, x: p.x, z: p.z }; }
    const hereSink = S.heightAt(p.x, p.z) - p.y - s.base;
    if (hereSink > s.sink) { s.sink = hereSink; s.sinkAt = { t: T, x: p.x, z: p.z }; }
    const waiting = ((m.orders && m.orders.length) || m.pendingArea) && m.state === 'ready' && !(m.steps && m.steps.length) && !(trav && trav.driving(m));
    if (waiting) { s.idle += D; s.idleNow += D; if (s.idleNow > 6 && !s.idleAt) s.idleAt = { t: T, x: p.x, z: p.z, state: m.state, orders: m.orders.length }; } else s.idleNow = 0;
  }
  if (process.env.TRACK && f % 60 === 0) for (const m of fleet) if ((m.label || m.kind).includes(process.env.TRACK)) { const p = m.root.position; G && G.at(p.x, p.z, g); console.log(`${T.toFixed(0)} s ${m.label}: (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) y ${p.y.toFixed(2)} ground ${S.heightAt(p.x, p.z).toFixed(2)} in window ${S.inside(p.x, p.z)} state ${m.state} step ${m.steps && m.steps[0] && m.steps[0].k} trip ${!!(trav && trav.driving(m))} kind ${g.kind} water ${(g.water || 0).toFixed(2)} slope ${(g.slope || 0).toFixed(2)}` + (process.env.REC ? ' rec ' + String(JSON.stringify(trav && trav.recs.get(m) || null, (k, v) => (k === 'path' || k === 'trail' || (v && v.root) || ArrayBuffer.isView(v)) ? undefined : (typeof v === 'number' ? +v.toFixed(2) : v))).slice(0, 600) + ' step ' + String(JSON.stringify(m.steps && m.steps[0], (k, v) => typeof v === 'number' ? +v.toFixed(2) : (Array.isArray(v) && v.length > 6) ? v.length : v)).slice(0, 300) + ' v ' + (m.v || 0).toFixed(2) + ' wait ' + JSON.stringify(m.waitFor ? (m.waitFor.label || 1) : m.giveWay ? 'giveway' : null) : '')); }
  for (const r of regs) { const p = r.m.root.position, d = Math.hypot(p.x - r.x, p.z - r.z); if (d < r.near) r.near = d; }
  // bodies inside each other (discs, as crew.js and vehicles.js lay them out)
  for (let i = 0; i < fleet.length; i++) for (let j = i + 1; j < fleet.length; j++) {
    const a = fleet[i], b = fleet[j];
    if (!a.discs || !b.discs || a.kind === 'crane' || b.kind === 'crane') continue;
    const pa = a.root.position, pb = b.root.position;
    if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > 12) continue;
    if (a.dockWith === b || b.dockWith === a || a.carrying === b || b.carrying === a || a.onBed || b.onBed) continue;
    const sa = Math.sin(a.root.rotation.y), ca = Math.cos(a.root.rotation.y), sb = Math.sin(b.root.rotation.y), cb = Math.cos(b.root.rotation.y);
    let worst = 0;
    for (const [za, ra] of a.discs) for (const [zb, rb] of b.discs) {
      const o = ra + rb - Math.hypot(pa.x + sa * za - pb.x - sb * zb, pa.z + ca * za - pb.z - cb * zb);
      if (o > worst) worst = o;
    }
    if (worst > 0.25) for (const [m, o] of [[a, b], [b, a]]) { const s = st.get(m); if (worst > s.overlap) { s.overlap = worst; s.overlapWith = o.label || o.kind; s.overlapAt = { t: T, x: pa.x, z: pa.z }; } }
  }
}

// report
const sorted = ft.slice().sort((a, b) => a - b);
const fr = { med: sorted[sorted.length >> 1], p99: sorted[Math.floor(sorted.length * 0.99)], max: sorted[sorted.length - 1], over50: ft.filter((x) => x > 50).length };
const at = (o) => o ? ` at ${o.t.toFixed(0)} s (${o.x.toFixed(1)}, ${o.z.toFixed(1)})` : '';
const rows = [];
for (const m of fleet) {
  const s = st.get(m), name = m.label || m.kind;
  const mine = regs.filter((r) => r.m === m);
  const dropped = mine.filter((r) => r.dropT !== null && !r.spot && r.dropFrac < 0.5);
  const away = mine.filter((r) => r.how !== 'refused' && r.near > 7);
  const left = mine.filter((r) => r.dropT === null);
  const row = { mode: MODE, seed, machine: name, kind: m.kind, orders: orders.filter((o) => o.m === m).map((o) => o.how), moved: +s.moved.toFixed(1),
    stuck: +s.stuck.toFixed(1), stuckAt: s.stuckAt, paused: +s.paused.toFixed(1), pausedAt: s.pausedAt, spin: +s.spin.toFixed(1), spinAt: s.spinAt, sink: +s.sink.toFixed(2), sinkAt: s.sinkAt,
    idle: +s.idle.toFixed(1), idleAt: s.idleAt, overlap: +s.overlap.toFixed(2), overlapWith: s.overlapWith, overlapAt: s.overlapAt, nan: s.nan,
    dropped: dropped.map((r) => ({ k: r.k, x: +r.x.toFixed(1), z: +r.z.toFixed(1), t: +r.dropT.toFixed(0), done: +r.dropFrac.toFixed(2), how: r.how })),
    away: away.map((r) => ({ k: r.k, x: +r.x.toFixed(1), z: +r.z.toFixed(1), near: +r.near.toFixed(1) })), done: mine.map((r) => +(r.dropT !== null ? r.dropFrac : frac(r.reg)).toFixed(2)), open: left.length, left: m.orders ? m.orders.length : 0 };
  rows.push(row);
  const bad = [];
  if (s.nan) bad.push('NaN position');
  if (s.stuck > 4) bad.push(`stuck ${s.stuck.toFixed(0)} s${at(s.stuckAt)}${s.stuckAt && s.stuckAt.step ? ' [' + s.stuckAt.step + ']' : ''}`);
  if (s.paused > 4) bad.push(`waits beyond the play area mid-job ${s.paused.toFixed(0)} s${at(s.pausedAt)}`);
  if (s.spin > 2) bad.push(`spinning ${s.spin.toFixed(0)} s${at(s.spinAt)}`);
  if (s.sink > 0.3) bad.push(`sank ${s.sink.toFixed(2)} m${at(s.sinkAt)}`);
  if (s.idle > 6) bad.push(`idle with orders ${s.idle.toFixed(0)} s${at(s.idleAt)}${s.idleAt ? ' [' + s.idleAt.state + ', ' + s.idleAt.orders + ' orders]' : ''}`);
  if (s.overlap > 0.25) bad.push(`inside ${s.overlapWith} ${s.overlap.toFixed(2)} m${at(s.overlapAt)}`);
  for (const r of away) bad.push(`never came within 7 m of patch ${r.k + 1} (${r.x.toFixed(1)}, ${r.z.toFixed(1)}; closest ${r.near.toFixed(0)} m${r.spot ? ', taken as a spot' : ''})`);
  for (const d of row.dropped) bad.push(`patch ${d.k + 1} (${d.x}, ${d.z}) faded at ${d.t} s with ${(d.done * 100).toFixed(0)}% worked (${d.how})`);
  if (s.moved < 1 && mine.length) bad.push(`never moved (orders: ${row.orders.join(', ')})`);
  if (bad.length || process.env.VERBOSE) console.log(`${MODE} seed ${seed} ${name}: ${bad.join('; ') || 'fine'} | orders ${row.orders.join(',')} done ${row.done.join(',')} moved ${row.moved} m`);
}
console.log(`${MODE} seed ${seed} frames: median ${fr.med.toFixed(1)} ms, p99 ${fr.p99.toFixed(1)}, worst ${fr.max.toFixed(0)}, ${fr.over50} over 50 ms (of ${ft.length})`);
if (process.env.FT) fs.writeFileSync(process.env.FT, JSON.stringify(ft.map((x) => +x.toFixed(3))));   // FT: every frame's time, for tools/stress.mjs (row 76)
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify({ mode: MODE, seed, season: SEASON, frames: fr, rows }, null, 1));
process.exit(0);
