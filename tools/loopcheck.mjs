// Excavate's haul loop check (Lane C, row 91, Eddie: "for load and sdump. it should be an infinate circuit that is made
// for the drivers"): an excavator digs a long painted strip with N dump trucks (TRUCKS, default 3) carrying the sand off,
// round and round: wait in line short of the digger, back in, load, drive out forward, the haul road to the tip, tip,
// the way back to the line.
//   node tools/loopcheck.mjs [--seeds 1,2,3,4] [--secs 300] [--trucks 3] [--json]
//        [--min-loops N] [--max-stops N] [--max-headon N]   (a gate: exits 1 past any of them)
// Measured over every truck, four times a second:
//   loops     loads each truck tipped (the fewest of any truck, and all of them)
//   stops     times a truck on its way somewhere (not in line for its turn, not being loaded, not tipping) stood still
//             longer than 3 s
//   head-on   times two trucks, both moving, came nose to nose: under 6 m apart, facing more than 120 degrees apart,
//             closing on each other, each in the other's way (not side by side in two lanes)
//   clash     seconds two machines' bodies overlapped
// Runs inside tools/world/harness.mjs (one child a seed).
// The gate (row 91, Dec 17): node tools/loopcheck.mjs --min-loops 1 --max-stops 12 --max-headon 2 (4 seeds). Before the
// loop (c708462): 14 loads, a truck with none, 10 stops, 0 head-on, bodies overlapped 474 s; with it: 25 loads, fewest 1,
// 9 stops, 1 head-on, 174 s. Stops and head-on to zero is row 108's job (right of way).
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
  const box = (m) => { const h = m.heading || 0, p = m.root.position, HS = m.halfSize || { x: 1.2, z: 2 }, bo = (m.boxOffset && m.boxOffset.z) || 0; return { x: p.x + Math.sin(h) * bo, z: p.z + Math.cos(h) * bo, ux: Math.sin(h), uz: Math.cos(h), hx: HS.x, hz: HS.z }; };
  const overlap = (a, b) => {
    const ax = [[a.uz, -a.ux], [a.ux, a.uz], [b.uz, -b.ux], [b.ux, b.uz]];
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const [nx, nz] of ax) {
      const ra = a.hx * Math.abs(a.uz * nx - a.ux * nz) + a.hz * Math.abs(a.ux * nx + a.uz * nz);
      const rb = b.hx * Math.abs(b.uz * nx - b.ux * nz) + b.hz * Math.abs(b.ux * nx + b.uz * nz);
      if (Math.abs(dx * nx + dz * nz) > ra + rb) return false;
    }
    return true;
  };
  const st = new Map(TR.map((t) => [t, { lx: t.root.position.x, lz: t.root.position.z, vx: 0, vz: 0, still: 0, stopOn: false, loops: 0, tipped: false }]));
  const R = { stops: 0, stopT: 0, headon: 0, clash: 0, clashN: 0, stopsAt: [], headAt: [] };
  const clashOn = new Set(), headOn = new Set();
  const DT = 0.25, END = +SECS;
  for (let t = 0; t < END; t += DT) {
    run(DT);
    for (const T of TR) {
      const s = st.get(T), p = T.root.position, dx = p.x - s.lx, dz = p.z - s.lz, d = Math.hypot(dx, dz);
      s.vx = dx / DT; s.vz = dz / DT; s.lx = p.x; s.lz = p.z;
      if (process.env.PROBE && T.atHelper === E && !s.atE) { const tg = E.target || E.root.position, dx = tg.x - E.root.position.x, dz = tg.z - E.root.position.z, dl = Math.hypot(dx, dz) || 1; console.error(`seed ${seed} t ${t.toFixed(1)} loading ${T.label} fwd.dig ${((Math.sin(T.heading) * dx + Math.cos(T.heading) * dz) / dl).toFixed(2)} side ${(((p.x - E.root.position.x) * dz - (p.z - E.root.position.z) * dx) / dl).toFixed(2)}`); }
      s.atE = T.atHelper === E;
      // a load tipped: the bed went up with sand in it, and came down empty
      if ((T.tilt || 0) > 0.3 && (T.load || 0) > 1) s.tipped = true;
      if (s.tipped && (T.tilt || 0) < 0.05 && (T.load || 0) < 0.5) { s.tipped = false; s.loops++; }
      // standing still on its way somewhere
      const role = F && F.roleOf ? F.roleOf(T) : null, s0 = T.steps && T.steps[0];
      const going = s0 && s0.k === 'drive' && !s0.queue && role !== 'queue' && T.atHelper !== E && !((T.tilt || 0) > 0.02);
      if (going && d < 0.02) {
        s.still += DT;
        if (s.still > 3 && !s.stopOn) { s.stopOn = true; R.stops++; if (R.stopsAt.length < 6) R.stopsAt.push({ t: +t.toFixed(1), truck: T.label || T.kind, x: +p.x.toFixed(1), z: +p.z.toFixed(1), role }); if (process.env.TRACE) console.error(`seed ${seed} t ${t.toFixed(1)} stop ${T.label} role ${role} steps ${(T.steps || []).map((q) => q.k + (q.rear ? 'R' : '') + (q.loop ? 'H' : '')).join(' ')} why ${T._swing && F.now - T._swing.last < 0.6 ? 'swing' : ''}${s0.search ? 'think' : ''}${s0.route ? 'route' + s0.ri + '/' + s0.route.length : 'noroute'}${s0.detour ? ' detour' : ''}${s0.noRoute ? ' NR' : ''} tries ${s0.routeTries || 0} near ${[E, ...TR].filter((o) => o !== T).map((o) => Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z).toFixed(1)).join(',')} ldr ${E.state}`); }
        if (s.stopOn) R.stopT += DT;
      } else { s.still = 0; s.stopOn = false; }
    }
    if (process.env.DUMP && Math.abs(t % +process.env.DUMP) < 1e-6) console.error(`seed ${seed} t ${t.toFixed(0)} dig ${E.state} at ${E.root.position.x.toFixed(1)},${E.root.position.z.toFixed(1)} tgt ${E.target ? E.target.x.toFixed(1) + "," + E.target.z.toFixed(1) : "-"} st ${(E.steps || []).map((q) => q.k + (q.x != null ? "@" + q.x.toFixed(1) + "," + q.z.toFixed(1) : "")).join(" ")} blk ${E.blockedBy ? E.blockedBy.kind : "-"} || ` + TR.map((T) => `${T.label.split(' ')[0]} ${F && F.roleOf(T)} ${T.state} load ${(T.load || 0).toFixed(0)} loop ${T._loop ? T._loop.stage : '-'} at ${T.root.position.x.toFixed(1)},${T.root.position.z.toFixed(1)} steps ${(T.steps || []).map((q) => q.k + (q.rear ? 'R' : '') + (q.loop ? q.loop[0] : '') + (q.queue ? 'Q' : '')).join(' ')} ord ${(T.orders || []).length}`).join(' | '));
    // nose to nose
    for (let i = 0; i < TR.length; i++) for (let j = i + 1; j < TR.length; j++) {
      const A = TR[i], B = TR[j], a = st.get(A), b = st.get(B), pa = A.root.position, pb = B.root.position, key = i + '-' + j;
      const dist = Math.hypot(pa.x - pb.x, pa.z - pb.z), sa = Math.hypot(a.vx, a.vz), sb = Math.hypot(b.vx, b.vz);
      const face = Math.sin(A.heading) * Math.sin(B.heading) + Math.cos(A.heading) * Math.cos(B.heading);
      const closing = (pb.x - pa.x) * (a.vx - b.vx) + (pb.z - pa.z) * (a.vz - b.vz) > 0;
      // each driving toward the other (forward or back, along its own heading)
      const toward = (P, Q, v) => (Q.x - P.x) * v.vx + (Q.z - P.z) * v.vz > 0;
      // in each other's way: the other's middle within both bodies' widths of its line (side by side in two lanes is fine)
      const lat = (P, h, Q) => Math.abs((Q.x - P.x) * Math.cos(h) - (Q.z - P.z) * Math.sin(h));
      const wide = ((A.halfSize ? A.halfSize.x : 1.2) + (B.halfSize ? B.halfSize.x : 1.2)) + 0.3;
      if (dist < 6 && sa > 0.3 && sb > 0.3 && face < -0.5 && closing && toward(pa, pb, a) && toward(pb, pa, b) && lat(pa, A.heading, pb) < wide && lat(pb, B.heading, pa) < wide) {
        if (!headOn.has(key)) { headOn.add(key); R.headon++; if (R.headAt.length < 6) R.headAt.push({ t: +t.toFixed(1), x: +((pa.x + pb.x) / 2).toFixed(1), z: +((pa.z + pb.z) / 2).toFixed(1) }); if (process.env.TRACE) console.error(`seed ${seed} t ${t.toFixed(1)} head-on ${A.label}(${F && F.roleOf(A)} ${(A.steps || []).map((q) => q.k + (q.rear ? 'R' : '') + (q.loop ? q.loop[0] : '') + (q.queue ? 'Q' : '')).join(' ')}) ${B.label}(${F && F.roleOf(B)} ${(B.steps || []).map((q) => q.k + (q.rear ? 'R' : '') + (q.loop ? q.loop[0] : '') + (q.queue ? 'Q' : '')).join(' ')}) dist ${dist.toFixed(1)}`); }
      } else if (dist > 8) headOn.delete(key);
    }
    const ms = [E, ...TR], boxes = ms.map(box);
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      const key = i + '-' + j;
      if (overlap(boxes[i], boxes[j])) { R.clash += DT; if (!clashOn.has(key)) { clashOn.add(key); R.clashN++; } } else clashOn.delete(key);
    }
  }
  const loops = TR.map((T) => st.get(T).loops);
  fs.writeFileSync(OUTF, JSON.stringify({ seed, okArea, okTeam, loops, R }));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = flag('--seeds', '1,2,3,4').split(',').map(Number), SECS = +flag('--secs', 300), NT = +flag('--trucks', process.env.TRUCKS || 3);
const MINL = flag('--min-loops', null), MAXS = flag('--max-stops', null), MAXH = flag('--max-headon', null);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-loop-'));
const one = (sd) => new Promise((done) => {
  const outf = path.join(TMP, sd + '.json');
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/loopcheck.mjs'), '--one', String(sd), String(SECS), String(NT), outf], { cwd: GAME, env: process.env });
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
  if (r.err) { console.log(`FAIL loop seed ${r.seed}: ${r.err}`); fail = true; continue; }
  console.log(`loop seed ${r.seed}: ${r.okArea && r.okTeam ? '' : '(not started) '}loads tipped by each truck ${r.loops.join(', ')}; ${r.R.stops} stops on the way (${r.R.stopT.toFixed(0)} s)${r.R.stopsAt.length ? ' ' + r.R.stopsAt.map((q) => `${q.truck} ${q.role || '-'} at ${q.x},${q.z} t ${q.t}`).join('; ') : ''}; ${r.R.headon} head-on${r.R.headAt.length ? ' ' + r.R.headAt.map((q) => `at ${q.x},${q.z} t ${q.t}`).join('; ') : ''}; bodies overlapped ${r.R.clash.toFixed(1)} s (${r.R.clashN} times)`);
}
const minL = ok.length ? Math.min(...ok.map((r) => Math.min(...r.loops))) : 0, allL = ok.reduce((s, r) => s + r.loops.reduce((a, b) => a + b, 0), 0);
const stops = ok.reduce((s, r) => s + r.R.stops, 0), head = ok.reduce((s, r) => s + r.R.headon, 0), clash = ok.reduce((s, r) => s + r.R.clash, 0);
console.log(`loop all (${NT} trucks, ${ok.length} runs of ${SECS} s): ${allL} loads tipped, fewest by one truck ${minL}; ${stops} stops on the way; ${head} head-on; bodies overlapped ${clash.toFixed(1)} s`);
if (MINL != null && minL < +MINL) { console.log(`FAIL loop: a truck tipped only ${minL} loads (want ${MINL})`); fail = true; }
if (MAXS != null && stops > +MAXS) { console.log(`FAIL loop: ${stops} stops on the way (most ${MAXS})`); fail = true; }
if (MAXH != null && head > +MAXH) { console.log(`FAIL loop: ${head} head-on (most ${MAXH})`); fail = true; }
process.exit(fail ? 1 : 0);
