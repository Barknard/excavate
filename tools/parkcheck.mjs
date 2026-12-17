// Excavate's loading-spot check (Lane C, row 86, Eddie: "i want to see the dumptruck flawless pull next to the
// excavator, after it follows it to the dig site"): an excavator teamed with a dump truck digs a painted patch in the
// sandbox, and every time the truck comes back to be loaded it is measured from the moment it set off (empty after a
// tip, or at the start) to the moment it stands at the loading spot (truckbase.js atHelper):
//   time      seconds to get there (from when it plans its way in, after the tip)
//   flips     changes between driving forward and backing up on the way (a clean swing past and back-in is 1)
//   tries     how many times it set off for the spot again (helpTries; 0 is one clean go)
//   reach     the bed was in the arm's dump reach when it stopped (foreman.inReach)
//   shuffle   metres it moved while standing there being loaded (0 is parked still)
//   hits      row 87: while it is loaded, seconds the excavator's tracks or house, its arm (below the bed floor or in the
//             cab) or the back of its house (the counterweight) is inside the truck's body; and how far the back of the
//             house cleared the truck at its closest
// FOLLOW=1: the excavator and its truck start together and the strip is 14 to 20 m off (Eddie's row 86 case); TRUCKS=2:
// a second truck may join; TRACE=1, JOBTRACE=1, HITTRACE=1 print what happens.
//   node tools/parkcheck.mjs [--seeds 1,2,3,4] [--secs 240] [--max-flips N]   (FOLLOW=1, TRUCKS=2: see below)
// Runs inside tools/world/harness.mjs (one child a seed: its own spot, heading and truck start).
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
  const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const { assist } = await import(path.join(process.cwd(), 'src/teamup.js'));
  const { Region } = await import(path.join(process.cwd(), 'src/region.js'));
  const S = X.sand;
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 4243) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const E = X.fleet.find((m) => m.kind === (process.env.DIGGER || 'excavator')), T = X.fleet.find((m) => m.kind === 'dumptruck');
  // everyone else parked along the far edge, toys moved out of the way
  X.fleet.forEach((o, i) => { if (o !== E && o !== T && o.root) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; o.parked = true; } });
  let k = 0;
  for (const toy of (X.extras && X.extras.toys) || []) { if (toy.st !== 'out' || toy.z > 22) continue; toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = S.heightAt(toy.x, toy.z); k++; X.extras.placeToy(toy); }
  // FOLLOW=1: the digger and its truck start side by side and the strip is painted 14 to 20 m off (Eddie's row 86: the
  // truck follows its excavator to the dig site); else the digger stands at the strip and the truck starts 12 to 18 m off
  const FOLLOW = !!process.env.FOLLOW;
  let ex = (rnd() * 2 - 1) * 8, ez = -4 + (rnd() * 2 - 1) * 6, eh = rnd() * 6.283;
  const ta = rnd() * 6.283, tr = 12 + rnd() * 6;
  let tx = Math.max(-24, Math.min(24, ex + Math.cos(ta) * tr)), tz = Math.max(-24, Math.min(18, ez + Math.sin(ta) * tr)), th = rnd() * 6.283;
  if (FOLLOW) {
    // they start where the truck would have; the strip goes where the digger was, at its random heading
    const sx = ex, sz = ez;
    ex = tx; ez = tz; th = Math.atan2(sx - ex, sz - ez); eh = th;
    tx = ex + Math.cos(th) * 4.2; tz = ez - Math.sin(th) * 4.2;
    E.root.position.set(ex, 0, ez); E.heading = eh;
    T.root.position.set(tx, 0, tz); T.heading = th;
    E.paintAt = { x: sx, z: sz };
  } else {
    E.root.position.set(ex, 0, ez); E.heading = eh;
    T.root.position.set(tx, 0, tz); T.heading = th;
  }
  // other trucks that may join the digger's crew (TRUCKS=2 or 3): parked 10 m off, free to come
  const more = X.fleet.filter((o) => o.kind === 'dumptruck' && o !== T).slice(0, Math.max(0, (+process.env.TRUCKS || 1) - 1));
  more.forEach((o, i) => { o.parked = false; o.root.position.set(Math.max(-24, Math.min(24, tx + (i + 1) * 5)), 0, Math.max(-24, Math.min(18, tz - 6))); o.heading = rnd() * 6.283; });
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  // a strip painted straight ahead of the digger, 3.5 to 10 m out
  const fx = Math.sin(eh), fz = Math.cos(eh), P0 = E.paintAt || { x: ex, z: ez };
  const reg = new Region(S.size), x0 = P0.x + fx * 3.5, z0 = P0.z + fz * 3.5, x1 = P0.x + fx * 10, z1 = P0.z + fz * 10;
  reg.line(x0, z0, x1, z1, 2.2, 0.4);
  reg.stroke = { x: x0, z: z0, base: S.heightAt(x0, z0), dx: fx, dz: fz };
  X.select(E); const okArea = X.input.areaOrder(E, reg) !== false; X.select(null);
  const okTeam = assist(E, T);
  const F = X.fleet.foreman;
  // row 87 (Eddie: "the truck sits too close and is hit by the excavator"): points on the digger's moving parts, checked
  // against the truck's body while it is being loaded. A bucket inside the bed is fine; anything inside the truck below
  // the bed floor, in the cab, or the back of the house anywhere in the truck's box is a hit.
  const V3 = E.root.position.constructor, pt = new V3();
  const PARTS = [];
  if (E.upper) for (const sx of [-1.17, 0, 1.17]) for (const y of [0.55, 1.0]) PARTS.push([E.upper, sx, y, -1.6, 'tail']);
  for (const sx of [-1.45, 1.45]) for (const z of [-2.0, -1, 0, 1, 2.0]) PARTS.push([E.root, sx, 0.4, z, 'body']);
  if (E.upper) for (const sx of [-1.17, 1.17]) PARTS.push([E.upper, sx, 0.8, 1.2, 'body']);
  if (E.boom) for (const z of [0.6, 1.4, 2.2, 3.0]) PARTS.push([E.boom, 0, 0.1, z, 'arm']);
  if (E.stick) for (const z of [0, 0.6, 1.2, 1.8]) PARTS.push([E.stick, 0, 0, z, 'arm']);
  if (E.bucket) for (const [x, y, z] of [[-0.37, 0.3, 0.4], [0.37, 0.3, 0.4], [0, 0, 0.9], [0, 0.48, 0.4]]) PARTS.push([E.bucket, x, y, z, 'arm']);
  const HS = T.halfSize || { x: 1.14, z: 2.33 }, BO = (T.boxOffset && T.boxOffset.z) || 0, BED = T.spec && T.spec.bed ? T.spec.bed[1] : 1.62;
  const hitsNow = () => {
    const h = T.heading || 0, c = Math.cos(h), sn = Math.sin(h), tp = T.root.position;
    let tail = 0, arm = 0, gap = Infinity, bgap = Infinity, body = 0;
    for (const [o, x, y, z, kind] of PARTS) {
      o.updateWorldMatrix && o.updateWorldMatrix(true, false);
      pt.set(x, y, z); o.localToWorld(pt);
      const dx = pt.x - tp.x, dz = pt.z - tp.z, lx = dx * c - dz * sn, lz = dx * sn + dz * c - BO, ly = pt.y - tp.y;
      const ox = Math.max(0, Math.abs(lx) - HS.x), oz = Math.max(0, Math.abs(lz) - HS.z);
      if (kind === 'tail') gap = Math.min(gap, Math.hypot(ox, oz));
      if (kind === 'body') bgap = Math.min(bgap, Math.hypot(ox, oz));
      if (ox > 0 || oz > 0) continue;
      if (kind === 'tail') tail = 1;
      else if (kind === 'body') body = 1;
      else if (ly < BED - 0.15 || (lz > 0.9 && ly < 2.7)) arm = 1;
    }
    return { tail, arm, gap, bgap, body };
  };
  const eps = [];
  let ep = { t0: 0, flips: 0, dir: 0, tries: 0 }, at = null, shuffle = null, lx = T.root.position.x, lz = T.root.position.z, lastLoad = T.load || 0;
  const DT = 0.25, END = +SECS; let ep_k = '';
  for (let t = 0; t < END; t += DT) {
    run(DT);
    const p = T.root.position, dx = p.x - lx, dz = p.z - lz, d = Math.hypot(dx, dz);
    lx = p.x; lz = p.z;
    const load = T.load || 0;
    if (process.env.JOBTRACE) { const C = F && F.crewOf(T), key = (T.job ? T.job.kind + (T.job.crew ? '/crew' : '') + (T.job.mate === E ? '/E' : '') : '-') + ' ' + (C ? F.role(C, T) + ' act' + C.actives.length + ' trk' + C.trucks.length : 'nocrew') + ' Est ' + E.state + ' area ' + !!E.area + ' assist ' + (T.assisting === E) + ' helping ' + (E.helping === T); if (key !== ep_k) { ep_k = key; console.error(`seed ${seed} t ${t.toFixed(2)} ${key}`); } }
    if (!at && ep && ep.t0 >= 0) {
      if (d > 0.04) {
        const dir = dx * Math.sin(T.heading) + dz * Math.cos(T.heading) >= 0 ? 1 : -1;
        if (ep.dir && dir !== ep.dir) {
          ep.flips++;
          if (process.env.TRACE) { const q = T.steps[0] || {}; console.error(`seed ${seed} t ${t.toFixed(2)} flip to ${dir > 0 ? 'fwd' : 'rev'} at ${p.x.toFixed(1)},${p.z.toFixed(1)} h ${(T.heading * 57.3 % 360).toFixed(0)} step ${q.k || '-'}${q.rear ? ' rear' : ''}${q.leg ? ' leg' : ''}${q.rev ? ' rev' : ''}${q.must ? ' must' : ''}${q.giveWay ? ' giveway' : ''}${q.backout ? ' backout' : ''}${q.queue ? ' queue' : ''}${q.haul ? ' haul' : ''}${q.pullOut ? ' pullout' : ''} load ${(T.load || 0).toFixed(1)} orders ${T.orders.length} st ${T.state} job ${T.job ? T.job.kind : '-'} to ${q.x != null ? (+q.x).toFixed(1) + ',' + (+q.z).toFixed(1) : '-'} n ${T.steps.length} route ${T.route ? T.route.length || 1 : 0} tries ${T.helpTries || 0}`); }
        }
        ep.dir = dir;
      }
      ep.tries = Math.max(ep.tries, T.helpTries || 0);
      if (process.env.TRACE && T.helpTries !== ep.lastT) { ep.lastT = T.helpTries; console.error(`seed ${seed} t ${t.toFixed(2)} helpTries ${T.helpTries} at ${p.x.toFixed(1)},${p.z.toFixed(1)} steps ${T.steps.map((q) => q.k + (q.rear ? 'R' : '') + (q.x != null ? '(' + (+q.x).toFixed(1) + ',' + (+q.z).toFixed(1) + ')' : '')).join(' ')}`); }
      if (T.atHelper === E) {
        at = { follow: !!ep.follow, time: +(t - ep.t0).toFixed(2), flips: ep.flips, tries: Math.max(0, ep.tries - 1), reach: F && F.inReach ? !!F.inReach(E, T) : null, x: +T.root.position.x.toFixed(1), z: +T.root.position.z.toFixed(1), shuffle: 0 };
        eps.push(at); ep = null; shuffle = at;
      }
    } else if (at && shuffle) {
      shuffle.shuffle = +(shuffle.shuffle + d).toFixed(2);
      const H = hitsNow();
      if (process.env.HITTRACE && (H.body || H.arm || H.tail)) { const tq = T.root.position, eq = E.root.position, h = T.heading, lx = (eq.x - tq.x) * Math.cos(h) - (eq.z - tq.z) * Math.sin(h), lz = (eq.x - tq.x) * Math.sin(h) + (eq.z - tq.z) * Math.cos(h); console.error(`seed ${seed} t ${t.toFixed(2)} hit body ${H.body} arm ${H.arm} tail ${H.tail} E ${E.state} phase ${E.phase} E at truck-local ${lx.toFixed(2)},${lz.toFixed(2)} dh ${(((E.heading - h) * 57.3) % 360).toFixed(0)} Esteps ${(E.steps || []).length} T ${T.state} Tsteps ${T.steps.length}`); }
      shuffle.tailHit = (shuffle.tailHit || 0) + H.tail * DT; shuffle.armHit = (shuffle.armHit || 0) + H.arm * DT;
      shuffle.tailGap = Math.min(shuffle.tailGap ?? 9, +H.gap.toFixed(2)); shuffle.bodyGap = Math.min(shuffle.bodyGap ?? 9, +H.bgap.toFixed(2)); shuffle.bodyHit = (shuffle.bodyHit || 0) + H.body * DT;
      const ep2 = E.root.position, tq = T.root.position; shuffle.dist = +Math.hypot(ep2.x - tq.x, ep2.z - tq.z).toFixed(2);
      // it left the spot before it was full (the digger moved on to a new spot, or a first stop at the start): a new approach
      if (T.atHelper !== E) { at = null; shuffle = null; if (load < T.fillAt() - 0.5 && !(T.hauling && T.hauling())) ep = { t0: -1, flips: 0, dir: 0, tries: 0, follow: true }; }
    }
    // emptied at the tip: a new approach starts
    if (!ep && !at && lastLoad > 0.5 && load <= 0.5) ep = { t0: -1, flips: 0, dir: 0, tries: 0 };
    if (ep && ep.t0 < 0 && ((T.helpTries || 0) > 0 || (ep.follow && Math.hypot(dx, dz) > 0.02))) { ep.t0 = t; ep.dir = 0; ep.flips = 0; }
    lastLoad = load;
  }
  fs.writeFileSync(OUTF, JSON.stringify({ seed, okArea, okTeam, eps, loads: T.loadsCarried || null }));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = flag('--seeds', '1,2,3,4').split(',').map(Number), SECS = +flag('--secs', 240);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-park-'));
const one = (sd) => new Promise((done) => {
  const outf = path.join(TMP, sd + '.json');
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/parkcheck.mjs'), '--one', String(sd), String(SECS), outf], { cwd: GAME, env: process.env });
  let e = '';
  ch.stderr.on('data', (b) => { e += b; if (process.env.TRACE) process.stderr.write(b); }); ch.stdout.on('data', (b) => { e += b; });
  ch.on('close', () => { try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ seed: sd, err: e.slice(-1500) }); } });
});
const runs = await Promise.all(SEEDS.map(one));
fs.rmSync(TMP, { recursive: true, force: true });
let fail = false;
for (const r of runs) {
  if (r.err) { console.log(`FAIL park seed ${r.seed}: ${r.err}`); fail = true; continue; }
  console.log(`park seed ${r.seed}: ${r.okArea && r.okTeam ? '' : '(not started) '}${r.eps.length} approaches: ` + r.eps.map((a) => `${a.follow ? 'follow ' : ''}${a.time} s, ${a.flips} flips, ${a.tries} retries, ${a.reach ? 'in reach' : 'OUT of reach'}, shuffled ${a.shuffle} m, tail gap ${a.tailGap ?? '-'} m${a.tailHit ? ', TAIL HIT ' + a.tailHit + ' s' : ''}${a.armHit ? ', ARM HIT ' + a.armHit + ' s' : ''}`).join('; '));
}
const all = runs.filter((r) => !r.err).flatMap((r) => r.eps);
if (all.length) {
  const avg = (k) => +(all.reduce((s, a) => s + a[k], 0) / all.length).toFixed(2);
  const clean = all.filter((a) => a.flips <= 1 && a.tries === 0 && a.reach).length;
  const hit = all.filter((a) => a.tailHit || a.armHit || a.bodyHit), gaps = all.filter((a) => a.tailGap !== undefined).map((a) => a.tailGap);
  console.log(`park hits: ${hit.length} of ${all.length} loadings had the digger hit the truck (tail ${all.filter((a) => a.tailHit).length}, arm ${all.filter((a) => a.armHit).length}, tracks or house ${all.filter((a) => a.bodyHit).length}); tracks and house cleared it by ${Math.min(...all.map((a) => a.bodyGap ?? 9))} m at the least; back of the house cleared the truck by ${gaps.length ? Math.min(...gaps) : '-'} m at the least, ${gaps.length ? (gaps.reduce((x, y) => x + y, 0) / gaps.length).toFixed(2) : '-'} m on average`);
  console.log(`park all: ${all.length} approaches, ${clean} clean (one go, at most one change of direction, in reach), ${avg('time')} s, ${avg('flips')} flips, ${avg('tries')} retries, ${all.filter((a) => !a.reach).length} out of reach, shuffled ${avg('shuffle')} m`);
  const mf = flag('--max-flips', null);
  if (mf !== null && avg('flips') > +mf) { console.log(`FAIL park: ${avg('flips')} flips an approach, over ${mf}`); fail = true; }
} else { console.log('FAIL park: no approach finished'); fail = true; }
process.exit(fail ? 1 : 0);
