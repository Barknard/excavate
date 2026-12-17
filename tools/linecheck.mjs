// Excavate's loading line check (Lane C, rows 86/91, Eddie: "the dump trucks should get in a line to receive payload,
// and then go dump it ... maybe one at a time instead of all at once? ... we need a way to rank and prioritize order so
// that not all are fighting to move at the same time. also, moves need to be in realistic to move spots"):
// an excavator digs a long painted strip in the sandbox with N dump trucks (TRUCKS, default 3) carrying the sand off.
//   node tools/linecheck.mjs [--seeds 1,2,3,4] [--secs 300] [--trucks 3] [--json]
//        [--min-clean P] [--max-bad N] [--max-clash S]   (a gate: exits 1 past any of them)
// Measured over every truck, four times a second:
//   cycles     times a truck reached the loading spot; clean = one go, at most one change of direction, bed in reach
//   wait       seconds a truck stood still with somewhere to be (not being loaded, not tipping); and seconds the
//              excavator held its bucket up for a truck
//   movers     trucks moving within 14 m of the excavator at the same time: the most, and the share of time with two or more
//   clash      seconds two machines' bodies overlapped (truck and truck, truck and excavator), and how many times
//   bad goals  drive goals a truck was given that sat on another machine's body or on ground it can't stand on
//              (a tree, a rock, too steep, outside the sandbox)
// Runs inside tools/world/harness.mjs (one child a seed).
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (argv[0] === '--one') {
  const [, SEED, SECS, NT, OUTF] = argv;
  const seed = +SEED;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const { assist } = await import(path.join(process.cwd(), 'src/teamup.js'));
  const { Region } = await import(path.join(process.cwd(), 'src/region.js'));
  const { moverOf } = await import(path.join(process.cwd(), 'src/ground.js'));
  const S = X.sand, G = S.ground, g = {};
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 7717) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const E = X.fleet.find((m) => m.kind === (process.env.DIGGER || 'excavator'));
  const TR = X.fleet.filter((m) => m.kind === 'dumptruck').slice(0, +NT);
  // everyone else parked along the far edge, toys out of the way
  X.fleet.forEach((o, i) => { if (o !== E && !TR.includes(o) && o.root) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; o.parked = true; } });
  let k = 0;
  for (const toy of (X.extras && X.extras.toys) || []) { if (toy.st !== 'out' || toy.z > 22) continue; toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = S.heightAt(toy.x, toy.z); k++; X.extras.placeToy(toy); }
  const ex = (rnd() * 2 - 1) * 6, ez = -6 + (rnd() * 2 - 1) * 5, eh = rnd() * 6.283;
  E.root.position.set(ex, 0, ez); E.heading = eh;
  // the trucks scattered 10 to 20 m off, at random headings
  TR.forEach((t, i) => {
    let x = 0, z = 0;
    for (let n = 0; n < 80; n++) { const a = rnd() * 6.283, r = 10 + rnd() * 10; x = Math.max(-24, Math.min(24, ex + Math.cos(a) * r)); z = Math.max(-24, Math.min(18, ez + Math.sin(a) * r)); if (TR.slice(0, i).every((o) => Math.hypot(o.root.position.x - x, o.root.position.z - z) > 7) && Math.hypot(ex - x, ez - z) > 8) break; }
    t.root.position.set(x, 0, z); t.heading = rnd() * 6.283; t.parked = false;
  });
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  // a long strip ahead of the digger: 3.5 to 14 m out, so it digs the whole run with the trucks coming and going
  const fx = Math.sin(eh), fz = Math.cos(eh);
  const reg = new Region(S.size), x0 = ex + fx * 3.5, z0 = ez + fz * 3.5, x1 = ex + fx * 14, z1 = ez + fz * 14;
  reg.line(x0, z0, x1, z1, 2.4, 0.4);
  reg.stroke = { x: x0, z: z0, base: S.heightAt(x0, z0), dx: fx, dz: fz };
  X.select(E); const okArea = X.input.areaOrder(E, reg) !== false; X.select(null);
  let okTeam = false;
  for (const t of TR) okTeam = assist(E, t) || okTeam;
  const F = X.fleet.foreman;
  // bodies as boxes on the ground (halfSize, boxOffset)
  const box = (m) => { const h = m.heading || 0, p = m.root.position, HS = m.halfSize || { x: 1.2, z: 2 }, bo = (m.boxOffset && m.boxOffset.z) || 0; return { x: p.x + Math.sin(h) * bo, z: p.z + Math.cos(h) * bo, ux: Math.sin(h), uz: Math.cos(h), hx: HS.x, hz: HS.z }; };
  const overlap = (a, b, gap = 0) => {
    // separating axes: the four box edges
    const ax = [[a.uz, -a.ux], [a.ux, a.uz], [b.uz, -b.ux], [b.ux, b.uz]];
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const [nx, nz] of ax) {
      const ra = a.hx * Math.abs(a.uz * nx - a.ux * nz) + a.hz * Math.abs(a.ux * nx + a.uz * nz);
      const rb = b.hx * Math.abs(b.uz * nx - b.ux * nz) + b.hz * Math.abs(b.ux * nx + b.uz * nz);
      if (Math.abs(dx * nx + dz * nz) > ra + rb + gap) return false;
    }
    return true;
  };
  const inside = (b, x, z) => { const dx = x - b.x, dz = z - b.z; return Math.abs(dx * b.uz - dz * b.ux) < b.hx && Math.abs(dx * b.ux + dz * b.uz) < b.hz; };
  const mv = new Map(TR.map((t) => [t, moverOf(t)]));
  const groundBad = (t, x, z) => {
    if (!S.inside(x, z, 1)) return 'outside';
    if (!G || !G.at) return null;
    G.at(x, z, g);
    if (g.on === false) return 'outside';
    if (g.obstacle) return 'obstacle';
    if (g.slope > mv.get(t).maxSlope) return 'steep';
    return null;
  };
  const st = new Map(TR.map((t) => [t, { lx: t.root.position.x, lz: t.root.position.z, ep: { t0: -1, flips: 0, dir: 0, tries: 0 }, at: false, goal: null, lastLoad: t.load || 0 }]));
  const cycles = [], bad = [], R = { wait: 0, hold: 0, clash: 0, clashN: 0, maxMovers: 0, multi: 0, samples: 0, goals: 0, loads: 0 };
  const clashOn = new Set();
  const DT = 0.25, END = +SECS;
  for (let t = 0; t < END; t += DT) {
    run(DT);
    R.samples++;
    const boxes = new Map([[E, box(E)], ...TR.map((m) => [m, box(m)])]);
    let movers = 0;
    for (const T of TR) {
      const s = st.get(T), p = T.root.position, dx = p.x - s.lx, dz = p.z - s.lz, d = Math.hypot(dx, dz);
      s.lx = p.x; s.lz = p.z;
      const load = T.load || 0, atE = T.atHelper === E;
      if (d > 0.04 && Math.hypot(p.x - E.root.position.x, p.z - E.root.position.z) < 14) movers++;
      // standing with somewhere to be: a drive to do (not tipping, not being loaded)
      if (d < 0.02 && !atE && !(T.tilt > 0.02) && ((T.steps && T.steps.length) || (F && F.roleOf && F.roleOf(T) === 'queue'))) R.wait += DT;
      // each new drive goal it is given
      const s0 = T.steps && T.steps[0];
      if (s0 && s0.k === 'drive' && !s0.leg && s0.x != null) {
        const key = s0.x.toFixed(2) + ',' + s0.z.toFixed(2);
        if (key !== s.goal) {
          s.goal = key; R.goals++;
          const why = groundBad(T, s0.x, s0.z) || ([...boxes].some(([o, b]) => o !== T && inside(b, s0.x, s0.z)) ? 'on a machine' : null);
          if (why) bad.push({ t: +t.toFixed(2), why, x: +s0.x.toFixed(1), z: +s0.z.toFixed(1), step: Object.keys(s0).filter((q) => s0[q] === true).join(' ') });
        }
      } else if (!s0) s.goal = null;
      // its approach to the loading spot (as parkcheck)
      const ep = s.ep;
      if (!s.at && ep) {
        if (d > 0.04 && ep.t0 >= 0) { const dir = dx * Math.sin(T.heading) + dz * Math.cos(T.heading) >= 0 ? 1 : -1; if (ep.dir && dir !== ep.dir) ep.flips++; ep.dir = dir; }
        ep.tries = Math.max(ep.tries, T.helpTries || 0);
        if (ep.t0 < 0 && ((T.helpTries || 0) > 0 || d > 0.04)) { ep.t0 = t; ep.dir = 0; ep.flips = 0; }
        if (atE) { cycles.push({ time: +(t - Math.max(0, ep.t0)).toFixed(2), flips: ep.flips, tries: Math.max(0, ep.tries - 1), reach: F && F.inReach ? !!F.inReach(E, T) : null }); s.at = true; s.ep = null; }
      } else if (s.at && !atE) { s.at = false; if (load < T.fillAt() - 0.5 && !(F && F.roleOf && F.roleOf(T) === 'haul')) s.ep = { t0: -1, flips: 0, dir: 0, tries: 0 }; }   // (left part full to tip: not a new pull-in)
      if (!s.ep && !s.at && s.lastLoad > 0.5 && load <= 0.5) { s.ep = { t0: -1, flips: 0, dir: 0, tries: 0 }; R.loads++; }
      s.lastLoad = load;
    }
    R.maxMovers = Math.max(R.maxMovers, movers); if (movers >= 2) R.multi++;
    if (E.state === 'holding' && E.waitTruck) R.hold += DT;
    // bodies overlapping
    const ms = [E, ...TR];
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      const key = i + '-' + j, o = overlap(boxes.get(ms[i]), boxes.get(ms[j]));
      if (o) { R.clash += DT; if (i === 0) R.clashE = (R.clashE || 0) + DT; if (!clashOn.has(key)) { clashOn.add(key); R.clashN++; if (process.env.CLASHTRACE) { const a = ms[i], b = ms[j]; console.error(`seed ${seed} t ${t.toFixed(2)} clash ${a.kind}(${a.state}) ${b.kind}(${b.state} steps ${(b.steps || []).map((q) => q.k + (q.rear ? 'R' : '') + (q.queue ? 'Q' : '') + (q.leg ? 'L' : '')).join(' ')} atE ${b.atHelper === E} load ${(b.load || 0).toFixed(1)}) dist ${Math.hypot(a.root.position.x - b.root.position.x, a.root.position.z - b.root.position.z).toFixed(2)}`); } } } else clashOn.delete(key);
    }
  }
  fs.writeFileSync(OUTF, JSON.stringify({ seed, okArea, okTeam, cycles, bad, R, dug: E.area && E.area.count ? null : null }));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = flag('--seeds', '1,2,3,4').split(',').map(Number), SECS = +flag('--secs', 300), NT = +flag('--trucks', process.env.TRUCKS || 3);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-line-'));
const one = (sd) => new Promise((done) => {
  const outf = path.join(TMP, sd + '.json');
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/linecheck.mjs'), '--one', String(sd), String(SECS), String(NT), outf], { cwd: GAME, env: process.env });
  let e = '';
  ch.stderr.on('data', (b) => { e += b; if (process.env.TRACE) process.stderr.write(b); }); ch.stdout.on('data', (b) => { e += b; });
  ch.on('close', () => { try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ seed: sd, err: e.slice(-1500) }); } });
});
const runs = await Promise.all(SEEDS.map(one));
fs.rmSync(TMP, { recursive: true, force: true });
if (argv.includes('--json')) { console.log(JSON.stringify(runs, null, 1)); process.exit(0); }
let fail = false;
const ok = runs.filter((r) => !r.err);
for (const r of runs) {
  if (r.err) { console.log(`FAIL line seed ${r.seed}: ${r.err}`); fail = true; continue; }
  const c = r.cycles, clean = c.filter((a) => a.flips <= 1 && a.tries === 0 && a.reach).length;
  console.log(`line seed ${r.seed}: ${r.okArea && r.okTeam ? '' : '(not started) '}${c.length} loadings, ${clean} clean, ${r.R.loads} loads tipped; trucks stood waiting ${r.R.wait.toFixed(0)} s, digger held for a truck ${r.R.hold.toFixed(0)} s; up to ${r.R.maxMovers} trucks moving near it (two or more ${(100 * r.R.multi / r.R.samples).toFixed(0)}% of the time); bodies overlapped ${r.R.clash.toFixed(1)} s (${r.R.clashN} times; with the digger ${(r.R.clashE || 0).toFixed(1)} s); ${r.bad.length} bad goals of ${r.R.goals}${r.bad.length ? ': ' + r.bad.slice(0, 4).map((b) => `${b.why} at ${b.x},${b.z} (${b.step})`).join('; ') : ''}`);
}
const C = ok.flatMap((r) => r.cycles), clean = C.filter((a) => a.flips <= 1 && a.tries === 0 && a.reach).length;
const sum = (k) => ok.reduce((s, r) => s + r.R[k], 0), B = ok.reduce((s, r) => s + r.bad.length, 0);
const avgT = C.length ? (C.reduce((s, a) => s + a.time, 0) / C.length).toFixed(1) : '-';
const cleanP = C.length ? Math.round(100 * clean / C.length) : 0;
console.log(`line all (${NT} trucks): ${C.length} loadings, ${clean} clean (${cleanP}%), ${avgT} s to pull in; ${sum('loads')} loads tipped; waiting ${(sum('wait') / ok.length).toFixed(0)} s a run, digger held ${(sum('hold') / ok.length).toFixed(0)} s a run; two or more trucks moving near it ${(100 * sum('multi') / Math.max(1, sum('samples'))).toFixed(0)}% of the time; bodies overlapped ${sum('clash').toFixed(1)} s (${sum('clashN')} times); ${B} bad goals of ${sum('goals')}`);
const mc = flag('--min-clean', null), mb = flag('--max-bad', null), mx = flag('--max-clash', null);
if (mc !== null && cleanP < +mc) { console.log(`FAIL line: ${cleanP}% clean, under ${mc}%`); fail = true; }
if (mb !== null && B > +mb) { console.log(`FAIL line: ${B} bad goals, over ${mb}`); fail = true; }
if (mx !== null && sum('clash') > +mx) { console.log(`FAIL line: bodies overlapped ${sum('clash').toFixed(1)} s, over ${mx}`); fail = true; }
if (!C.length) { console.log('FAIL line: no loading finished'); fail = true; }
process.exit(fail ? 1 : 0);
