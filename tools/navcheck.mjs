// Excavate's navigation check (Lane C, row 80): how well machines a child sends about find their way over the
// preserve's own ground (hills, trees, water), measured trip by trip.
//   node tools/navcheck.mjs [--seeds 1,2,3] [--secs 240] [--json] [--max-stuck S --max-trees N --min-arrived P]
//   (a gate: exits 1 past any of them; tools/check.mjs stage 18 runs one seed)
// Each seed picks a spot in the Nature Preserve, slides the sim window there, sets a dump truck, a loader, a pickup, a bulldozer,
// an excavator and a skid steer (KINDS=...) down on open ground round it, then sends each one to a run of goals 8 to 30 m away, a new one as it arrives or after 45 s.
// Sampled four times a second, per trip:
//   arrived   reached its goal (within 1.8 m) in time
//   path      metres driven over the straight line
//   stuck     seconds with a drive to do that went nowhere for 4 s or more
//   steep     seconds standing on ground steeper than this machine climbs (ground.js moverOf maxSlope)
//   trees     times its nose ran into a tree trunk (a fresh contact, not each sample of one)
//   plans     route plans asked for (long-route plans and short searches), and trips that took three or more
// Goals the straight line reaches with nothing in the way are counted apart from blocked ones (a tree, steep ground or
// water on the line): the blocked ones are what the routing is for.
// Runs inside tools/world/harness.mjs (one child a seed).
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (argv[0] === '--one') {
  const [, SEED, SECS, OUTF] = argv;
  const seed = +SEED;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const { moverOf } = await import(path.join(process.cwd(), 'src/ground.js'));
  const nav = await import(path.join(process.cwd(), 'src/nav.js'));
  const S = X.sand, G = S.ground, g = {};
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 977) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  // a spot with some of everything round it: trees and steep ground within 20 m, open ground to set down on
  const look = (x, z) => { let trees = 0, steep = 0, open = 0; for (let a = 0; a < 24; a++) for (const r of [6, 12, 18]) { G.at(x + Math.cos(a * 0.26) * r, z + Math.sin(a * 0.26) * r, g); if (!g.on) return -1; if (g.obstacle === 2) trees++; else if (g.slope > 0.45) steep++; else if ((g.water || 0) < 0.05) open++; } return open > 30 ? Math.min(trees, 12) + Math.min(steep, 12) : -1; };
  let cx = 0, cz = 0, best = -1;
  for (let t = 0; t < 400; t++) { const x = (rnd() * 2 - 1) * 60, z = (rnd() * 2 - 1) * 60, v = look(x, z); if (v > best) { best = v; cx = x; cz = z; } if (best >= 16 && t > 60) break; }
  const PV = X.preserve;
  if (PV) { if (PV.cam) { PV.cam.target.x = cx; PV.cam.target.z = cz; } if (PV.reach) PV.reach(cx, cz); run(1); }
  // a few machines at a time, as a child sends them (the rest stay parked in the yard); one of each kind asked for
  const KINDS = (process.env.KINDS || 'dumptruck,loader,pickup,bulldozer,excavator,skidsteer').split(',');
  const ms = KINDS.map((k) => X.fleet.find((m) => m.root && m.goTo && m.kind === k)).filter(Boolean);
  const mvOf = new Map(ms.map((m) => [m, moverOf(m)]));
  // where a machine may stand: on the map, inside the sim, no tree or rock, not steep, not in water
  const okFor = (m, x, z, room = 1.5) => {
    if (!S.inside(x, z, 3)) return false;
    const mv = mvOf.get(m);
    for (const [dx, dz] of [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]]) { G.at(x + dx, z + dz, g); if (!g.on || g.obstacle || g.slope > mv.maxSlope * 0.8 || (g.water || 0) > 0.05) return false; }
    return true;
  };
  const spots = [];
  const free = (x, z) => spots.every((q) => Math.hypot(q.x - x, q.z - z) > 6);
  for (const m of ms) {
    let x = cx, z = cz;
    for (let t = 0; t < 400; t++) { const a = rnd() * 6.283, r = 4 + rnd() * 16; x = cx + Math.cos(a) * r; z = cz + Math.sin(a) * r; if (okFor(m, x, z, 2.5) && free(x, z)) break; }
    spots.push({ x, z });
    m.root.position.set(x, S.heightAt(x, z), z); m.heading = rnd() * 6.283;
  }
  run(3);
  for (const m of ms) if (m.state === 'asleep' || m.state === 'sleeping') m.wake && m.wake();
  run(1);
  const goalFor = (m) => {
    const p = m.root.position;
    for (let t = 0; t < 300; t++) {
      const a = rnd() * 6.283, r = 8 + rnd() * 22, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (Math.hypot(x - cx, z - cz) > 26 || !okFor(m, x, z)) continue;
      // blocked: the straight line crosses a tree, ground too steep for it, or water it should not wade
      let blocked = false;
      const n = Math.ceil(r * 2);
      for (let q = 1; q < n && !blocked; q++) { G.at(p.x + (x - p.x) * q / n, p.z + (z - p.z) * q / n, g); blocked = !g.on || g.obstacle === 2 || g.slope > mvOf.get(m).maxSlope || (g.water || 0) > mvOf.get(m).maxWade; }
      return { gx: x, gz: z, d0: r, blocked };
    }
    return null;
  };
  const V = X.excavator.root.position.constructor;
  const plansNow = () => nav.routeStats.plans + nav.navStats.n;
  const trips = [];
  const cur = new Map();
  const send = (m, now) => {
    const gl = goalFor(m);
    if (!gl) { cur.delete(m); return; }
    const p = m.root.position;
    const T = { m, kind: m.kind, ...gl, t0: now, arr: -1, len: 0, x: p.x, z: p.z, lx: p.x, lz: p.z, still: now, stuck: 0, steep: 0, trees: 0, inTree: false, p0: plansNow() };
    cur.set(m, T); trips.push(T);
    if (process.env.TRACE === m.kind) { const r = nav.groundRoute(m, gl.gx, gl.gz); const r2 = nav.groundRoute(m, gl.gx, gl.gz, { partial: true }); process.stderr.write(`ground route ${r ? r.map((q) => q.x.toFixed(0) + ',' + q.z.toFixed(0)).join(' ') : 'null'} partial ${r2 ? r2.length : 'null'}\n`); }
    if (process.env.TRACE === m.kind) process.stderr.write(`trip from ${p.x.toFixed(1)},${p.z.toFixed(1)} to ${gl.gx.toFixed(1)},${gl.gz.toFixed(1)} ${gl.blocked ? 'blocked' : 'clear'}\n`);
    m.goTo(new V(gl.gx, 0, gl.gz));
  };
  const END = +SECS, DT = 0.25, TRIP = 45;
  // plans are counted over the whole fleet: shared out by the trips running in that sample
  let t = 0, lastPlans = plansNow();
  for (const m of ms) send(m, 0);
  while (t < END) {
    run(DT); t += DT;
    const np = plansNow(), dp = np - lastPlans; lastPlans = np;
    const live = [...cur.values()];
    for (const T of live) {
      const m = T.m, p = m.root.position, mv = mvOf.get(m);
      if (dp) T.plans = (T.plans || 0) + dp / live.length;
      T.len += Math.hypot(p.x - T.x, p.z - T.z); T.x = p.x; T.z = p.z;
      if (Math.hypot(p.x - T.lx, p.z - T.lz) > 0.5) { T.lx = p.x; T.lz = p.z; T.still = t; } else if (t - T.still >= 4) T.stuck += DT;
      G.at(p.x, p.z, g);
      const s0 = m.steps && m.steps[0], how = !s0 ? 'none' : s0.k !== 'drive' ? s0.k : s0.leg ? 'leg' : s0.route ? 'route' : s0.search ? 'search' : s0.detour ? 'detour' : s0.aside ? 'aside' : 'plain';
      if (process.env.TRACE === m.kind && Math.round(t * 4) % 4 === 0) process.stderr.write(`t ${t} ${how} ${m.state} at ${p.x.toFixed(1)},${p.z.toFixed(1)} h ${(m.heading || 0).toFixed(2)} goal ${T.gx.toFixed(1)},${T.gz.toFixed(1)} slope ${g.slope.toFixed(2)}${s0 && s0.k === 'drive' ? ` step ${(+s0.x).toFixed(1)},${(+s0.z).toFixed(1)}${s0.route ? ' ri ' + s0.ri + '/' + s0.route.length : ''} n ${m.steps.length}` : ''}\n`);
      if (g.slope > mv.maxSlope) { T.steep += DT; (T.why || (T.why = {}))['steep ' + how] = ((T.why || {})['steep ' + how] || 0) + DT; }
      const h = m.heading || 0, fx = p.x + Math.sin(h) * (mv.halfL + 0.2), fz = p.z + Math.cos(h) * (mv.halfL + 0.2);
      const hit = G.obstacleAt(fx, fz) === 2 || G.obstacleAt(p.x, p.z) === 2;
      if (hit && !T.inTree) { T.trees++; (T.why || (T.why = {}))['tree ' + how] = ((T.why || {})['tree ' + how] || 0) + 1; }
      if (t - T.still >= 4) (T.why || (T.why = {}))['stuck ' + how] = ((T.why || {})['stuck ' + how] || 0) + DT;
      T.inTree = hit;
      if (Math.hypot(p.x - T.gx, p.z - T.gz) < 1.8) { if (process.env.TRACE === m.kind) process.stderr.write(`arrived ${t - T.t0}\n`); T.arr = t - T.t0; send(m, t); continue; }
      if (t - T.t0 >= TRIP) { const w = T.why || (T.why = {}); w['fail ' + how + ' ' + m.state] = (w['fail ' + how + ' ' + m.state] || 0) + 1; w.failD = (w.failD || 0) + Math.hypot(p.x - T.gx, p.z - T.gz); send(m, t); }
    }
  }
  const done = trips.filter((T) => T.arr >= 0 || END - T.t0 >= TRIP);
  fs.writeFileSync(OUTF, JSON.stringify({ seed, legs: +(nav.routeStats.legs / Math.max(1, nav.routeStats.plans - nav.routeStats.straight - nav.routeStats.none)).toFixed(2), spot: [+cx.toFixed(1), +cz.toFixed(1)], trips: done.map((T) => ({ kind: T.kind, blocked: T.blocked, d0: +T.d0.toFixed(1), arr: T.arr, path: +(T.len / T.d0).toFixed(2), stuck: T.stuck, steep: T.steep, trees: T.trees, plans: +(T.plans || 0).toFixed(1), why: T.why || {} })) }));
  process.exit(0);
}

// ------------------------------------------------------------------ the runner
const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = flag('--seeds', '1,2,3').split(',').map(Number), SECS = +flag('--secs', 240);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-nav-'));
const one = (sd) => new Promise((done) => {
  const outf = path.join(TMP, sd + '.json');
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/navcheck.mjs'), '--one', String(sd), String(SECS), outf], { cwd: GAME, env: process.env });
  let e = '';
  ch.stderr.on('data', (b) => { e += b; if (process.env.TRACE) process.stderr.write(b); }); ch.stdout.on('data', (b) => { e += b; });
  ch.on('close', () => { try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ seed: sd, err: e.slice(-1500) }); } });
});
const runs = await Promise.all(SEEDS.map(one));
if (process.env.WHY) { const w = {}; for (const r of runs) for (const T of r.trips || []) for (const [k, v] of Object.entries(T.why)) w[k] = +((w[k] || 0) + v).toFixed(2); console.log('why', JSON.stringify(w)); }
fs.rmSync(TMP, { recursive: true, force: true });
const bad = runs.filter((r) => r.err);
for (const r of bad) console.log(`FAIL nav seed ${r.seed}: ${r.err}`);
const all = runs.filter((r) => !r.err).flatMap((r) => r.trips);
const sum = (L, k) => L.reduce((s, T) => s + T[k], 0);
const line = (name, L) => {
  if (!L.length) return { name, n: 0 };
  const arr = L.filter((T) => T.arr >= 0);
  return { name, n: L.length, arrived: +(arr.length / L.length * 100).toFixed(1), time: arr.length ? +(sum(arr, 'arr') / arr.length).toFixed(1) : 0, path: arr.length ? +(sum(arr, 'path') / arr.length).toFixed(2) : 0,
    stuck: +(sum(L, 'stuck') / L.length).toFixed(2), steep: +(sum(L, 'steep') / L.length).toFixed(2), trees: +(sum(L, 'trees') / L.length).toFixed(2), plans: +(sum(L, 'plans') / L.length).toFixed(2), manyPlans: L.filter((T) => T.plans >= 3).length };
};
const wheel = (k) => !['excavator', 'bulldozer', 'skidsteer', 'backhoe'].includes(k);
const lines = [line('all', all), line('blocked', all.filter((T) => T.blocked)), line('clear', all.filter((T) => !T.blocked)), line('wheeled', all.filter((T) => wheel(T.kind))), line('tracked', all.filter((T) => !wheel(T.kind)))];
if (argv.includes('--json')) console.log(JSON.stringify({ lines, spots: runs.map((r) => r.spot) }));
else console.log('nav legs per routed plan: ' + runs.map((r) => r.legs).join(' ')), lines.forEach((L) => L.n &&  console.log(`nav ${L.name}: ${L.n} trips, arrived ${L.arrived}% in ${L.time} s, path ${L.path}x, per trip: stuck ${L.stuck} s, steep ${L.steep} s, trees ${L.trees}, plans ${L.plans} (${L.manyPlans} trips with 3+)`));
let fail = bad.length > 0;
const maxStuck = flag('--max-stuck', null), maxTrees = flag('--max-trees', null), minArr = flag('--min-arrived', null);
if (minArr !== null && lines[0].arrived < +minArr) { console.log(`FAIL nav: ${lines[0].arrived}% of trips arrived, under ${minArr}%`); fail = true; }
if (maxStuck !== null && lines[0].stuck > +maxStuck) { console.log(`FAIL nav: stuck ${lines[0].stuck} s a trip, over ${maxStuck}`); fail = true; }
if (maxTrees !== null && lines[0].trees > +maxTrees) { console.log(`FAIL nav: ${lines[0].trees} tree contacts a trip, over ${maxTrees}`); fail = true; }
process.exit(fail ? 1 : 0);
