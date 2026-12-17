// Excavate's right-of-way check (Lane C, row 108, Eddie: "if there are >2 vehciles trying to move in the same space, we
// need a rule to assign a primary for the other to follow until it out of the way ... so noone gets stuck like they do
// now"). Several machines are sent through the same small space at once and watched four times a second:
//   gap    a wall of parked machines with one opening (about two machines wide); three machines each side sent to the
//          far side, through the opening, both ways at once
//   swap   six machines round a circle, each sent to the point across it: all of them meet in the middle
// For every moving machine:
//   stuck     standing still (under 0.35 m in the window) with a drive to do; the longest such spell and the total
//   arrived   got to within 3 m of where it was sent before the time was up
//   clash     seconds two machines' bodies overlapped (movers and wall alike)
//   frozen    stuck with whatever it waits for (the machine given the space, the one ahead, the one in its way) not
//             moving either: the stuck Eddie means (waiting its turn while the other drives through is not)
//   node tools/gapcheck.mjs [gap swap] [--seeds 1,2,3,4] [--secs 90] [--json]
//        [--max-stuck S] [--max-frozen S] [--min-arrived F] [--max-clash S]   (a gate: exits 1 past any of them; F a share, 0..1)
// Runs inside tools/world/harness.mjs (one child a scene and seed).
// Row 108 (seeds 1-6, 90 s), without right of way -> with it (src/rightofway.js):
//   gap   got there 26 -> 34 of 36; frozen at most 8.3 -> 3.5 s; stuck 431 -> 325 s in all; overlapped 843 -> 586 s
//   swap  got there 36 -> 36 of 36; frozen at most 8.0 -> 3.3 s; stuck 335 -> 253 s in all; overlapped 230 -> 64 s
//   (the longest standstill, waiting a turn included, went 10.8 -> 20.8 s: one truck waiting for five to cross)
// The gate (tools/check.mjs, seeds 1-4): --max-frozen 5 --min-arrived 0.9 --max-clash 450.
// Since row 87 (contact.js: an excavator's raised arm is solid to taller machines) the wall has no machine with a
// turning house and an arm, and a machine counts as stuck only until it gets there. With main after row 87 and the old
// wall, gap fell to 17 of 24 (frozen 10.3 s) though nothing in the right of way changed: the parked excavator's arm
// reached over the opening. With this wall (seeds 1-4): gap 23 of 24, frozen 3.5 s; swap 24 of 24, frozen 3.3 s.
// Idle machines asked aside ahead of a mover (rightofway.js, after the gate sat near its bar on main c9b0c37), 24 seeds:
//   gap 136 -> 141 of 144 got there, overlapped 1414 -> 870 s; swap 142 -> 144 of 144, overlapped 535 -> 379 s. The
//   misses had been a machine that got there first standing awake in the next one's way, nosed into and shoved along.
//   A machine that does not get there is named with where it ended and what it was doing; WATCH=<label> prints one
//   machine's drive each second.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (argv[0] === '--one') {
  const [, SCENE, SEED, SECS, OUTF] = argv;
  const seed = +SEED;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const S = X.sand;
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 7717) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const V = X.excavator.root.position.constructor;
  const pick = [], kinds = (process.env.KINDS || 'dumptruck,dumptruck,loader,bulldozer,pickup,dumptruck').split(',');
  for (const k of kinds) { const m = X.fleet.find((o) => o.kind === k && o.root && o.goTo && !pick.includes(o)); if (m) pick.push(m); }
  for (const k of ['skidsteer', 'grader', 'roller', 'dumptruck']) if (pick.length < 6) { const m = X.fleet.find((o) => o.kind === k && o.root && o.goTo && !pick.includes(o)); if (m) pick.push(m); }
  const rest = X.fleet.filter((o) => o.root && !pick.includes(o));
  // everyone else parked along the far edge, toys out of the way
  rest.forEach((o, i) => { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; o.parked = true; });
  let k = 0;
  for (const toy of (X.extras && X.extras.toys) || []) { if (toy.st !== 'out' || toy.z > 22) continue; toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = S.heightAt(toy.x, toy.z); k++; X.extras.placeToy(toy); }
  const cx = (rnd() * 2 - 1) * 3, cz = -4 + (rnd() * 2 - 1) * 3, rot = rnd() * 6.283, ux = Math.sin(rot), uz = Math.cos(rot);
  // (a point in the scene's own frame: a along the wall, b across it)
  const at = (a, b) => ({ x: cx + uz * a + ux * b, z: cz - ux * a + uz * b });
  const wall = [], plan = [];
  if (SCENE === 'gap') {
    // the wall: parked machines in a row across the middle, an opening about two machines wide in it. Not the crane, nor
    // a machine with a house that turns and an arm (row 87 made a raised arm solid to tall machines): parked, its arm
    // reached out over the opening at whatever swing it stood at, and the opening was no longer the width set here
    const WALL_SKIP = new Set(['crane', 'excavator', 'feller', 'rockbreaker']);
    const posts = rest.filter((o) => !WALL_SKIP.has(o.kind)).slice(0, 6);
    const GAP = +(process.env.GAP || 7);
    posts.forEach((o, i) => {
      const side = i % 2 ? 1 : -1, n = Math.floor(i / 2), w = (o.halfSize ? o.halfSize.z : 2);
      const a = side * (GAP / 2 + w + n * (w * 2 + 0.3)), p = at(a, 0);
      o.root.position.set(p.x, 0, p.z); o.heading = rot + Math.PI / 2; o.parked = true; wall.push(o);
    });
    pick.forEach((m, i) => {
      const side = i % 2 ? 1 : -1, n = Math.floor(i / 2);
      const a = (n - 1) * 5.5 + (rnd() - 0.5), s = at(a, side * (11 + rnd() * 2)), g = at(-a * 0.6, -side * 12);
      plan.push({ m, s, g, h: Math.atan2(g.x - s.x, g.z - s.z) + (rnd() - 0.5) * 0.6 });
    });
  } else {
    // swap: round a circle, each to the point across
    const R0 = 11, a0 = rnd() * 6.283;
    pick.forEach((m, i) => {
      const a = a0 + i / pick.length * 6.283, s = { x: cx + Math.cos(a) * R0, z: cz + Math.sin(a) * R0 }, g = { x: cx - Math.cos(a) * R0, z: cz - Math.sin(a) * R0 };
      plan.push({ m, s, g, h: Math.atan2(g.x - s.x, g.z - s.z) + (rnd() - 0.5) * 0.5 });
    });
  }
  for (const P of plan) { const m = P.m; m.parked = false; if (m.orders) m.orders.length = 0; if (m.steps) m.steps.length = 0; m.root.position.set(P.s.x, 0, P.s.z); m.heading = P.h; }
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  run(0.5);
  for (const P of plan) P.m.goTo(new V(P.g.x, 0, P.g.z));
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
  const W = new Map(plan.map((P) => [P.m, { x: P.m.root.position.x, z: P.m.root.position.z, st: 0, worst: 0, total: 0, at: null, arrT: -1, fz: 0, fworst: 0, px: P.m.root.position.x, pz: P.m.root.position.z }]));
  const R = { clash: 0, clashN: 0 }, on = new Set(), last = new Map();
  const DT = 0.25, END = +SECS, all = plan.map((P) => P.m).concat(wall);
  let allT = -1;
  for (let t = 0; t < END; t += DT) {
    run(DT);
    // who moved this quarter second (a machine waiting on one that moves is waiting its turn, not stuck)
    const movedQ = new Set();
    for (const o of all) { const q = o.root.position, l = last.get(o); if (l && Math.hypot(q.x - l[0], q.z - l[1]) > 0.04) movedQ.add(o); last.set(o, [q.x, q.z]); }
    for (const P of plan) {
      const m = P.m, w = W.get(m), p = m.root.position, st = m.steps && m.steps[0];
      if (w.arrT < 0 && Math.hypot(p.x - P.g.x, p.z - P.g.z) < 3) w.arrT = t;
      // got there (within 3 m, the scene's own measure): edging the last metre beside a machine that got there first
      // is parking, not being stuck in the crowd, so it counts no more
      if (process.env.WATCH && (m.label || m.kind) === process.env.WATCH && Math.abs(t * 4 - Math.round(t * 4)) < 0.01 && Math.round(t * 4) % 4 === 0) console.error(`t ${t.toFixed(0)} ${p.x.toFixed(1)},${p.z.toFixed(1)} ${m.state} ${(m.steps || []).map((q) => q.k + (q.giveWay ? 'G' : '') + (q.aside ? 'A' : '') + (q.detour ? 'D' : '') + (q.rev ? '<' : '') + (q.k === 'drive' ? '>' + (+q.x).toFixed(1) + ',' + (+q.z).toFixed(1) + (q.route ? 'r' + (q.ri||0) + '/' + q.route.length : '') : '')).join(' ')} row ${m._row && m._row.for ? (m._row.for.label || m._row.for.kind) : '-'} wait ${m.waitFor ? (m.waitFor.label || m.waitFor.kind) : '-'} blk ${m.blocker ? (m.blocker.label || m.blocker.kind) : '-'} ahead ${m._ahead ? (m._ahead.who.label || m._ahead.who.kind) + '@' + m._ahead.dist + (m._ahead.who.parked ? 'P' : '') : '-'}`);
      if (w.arrT >= 0) continue;
      const driving = st && st.k === 'drive' && !st.hold;
      if (!driving || Math.hypot(p.x - w.x, p.z - w.z) > 0.35) { w.x = p.x; w.z = p.z; w.st = 0; w.fz = 0; continue; }
      // stuck for real: standing, and whatever it waits for (the machine given the space, the one ahead, the one in
      // its way) not moving either
      const F = X.fleet.foreman, on = (F && F.row && F.row.waiting(m) && m._row.for) || m.waitFor || m.blocker;
      if (on && movedQ.has(on)) w.fz = 0;
      else if ((w.fz += DT) > w.fworst) w.fworst = w.fz;
      w.st += DT;
      if (w.st > 1) w.total += DT;
      if (w.st > w.worst) { w.worst = w.st; w.at = { t: +t.toFixed(1), x: +p.x.toFixed(1), z: +p.z.toFixed(1) }; }
      if (process.env.TRACE && Math.abs(w.st - 3) < DT / 2) console.error(`${SCENE} seed ${seed} t ${t.toFixed(1)} stuck ${m.label || m.kind} at ${p.x.toFixed(1)},${p.z.toFixed(1)} state ${m.state} steps ${(m.steps || []).map((q) => q.k + (q.giveWay ? 'G' : '') + (q.detour ? 'D' : '') + (q.rev ? '<' : '') + (q.route ? 'r' : '')).join(' ')} blocker ${m.blocker ? (m.blocker.label || m.blocker.kind) : '-'}`);
    }
    if (allT < 0 && plan.every((P) => W.get(P.m).arrT >= 0)) allT = t;
    const bx = all.map(box);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      if (i >= plan.length && j >= plan.length) continue;
      const key = i + '-' + j;
      if (overlap(bx[i], bx[j])) { R.clash += DT; if (!on.has(key)) { on.add(key); R.clashN++; } } else on.delete(key);
    }
  }
  const per = plan.map((P) => {
    const w = W.get(P.m), m = P.m, p = m.root.position;
    const o = { m: m.label || m.kind, worst: +w.worst.toFixed(1), frozen: +w.fworst.toFixed(1), total: +w.total.toFixed(1), at: w.at, arr: +w.arrT.toFixed(1) };
    // (one that never got there: where it ended, how far short, what it was doing)
    if (w.arrT < 0) o.end = { x: +p.x.toFixed(1), z: +p.z.toFixed(1), g: [+P.g.x.toFixed(1), +P.g.z.toFixed(1)], short: +Math.hypot(p.x - P.g.x, p.z - P.g.z).toFixed(1), state: m.state, steps: (m.steps || []).map((q) => q.k + (q.giveWay ? 'G' : '') + (q.detour ? 'D' : '') + (q.rev ? '<' : '')).join(' '), blocker: m.blocker ? (m.blocker.label || m.blocker.kind) : '-' };
    return o;
  });
  fs.writeFileSync(OUTF, JSON.stringify({ scene: SCENE, seed, n: plan.length, wall: wall.length, per, allT, R }));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SCENES = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] || '').startsWith('--'));
const scenes = SCENES.length ? SCENES : ['gap', 'swap'];
const SEEDS = flag('--seeds', '1,2,3,4').split(',').map(Number), SECS = +flag('--secs', 90);
const MAXS = flag('--max-stuck', null), MAXF = flag('--max-frozen', null), MINA = flag('--min-arrived', null), MAXC = flag('--max-clash', null);
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-gap-'));
const harness = path.join(GAME, 'tools/world/harness.mjs');
const one = (sc, seed) => new Promise((done) => {
  const outf = path.join(RUN, `${sc}-${seed}.json`);
  const ch = spawn(process.execPath, [harness, path.join(GAME, 'tools/gapcheck.mjs'), '--one', sc, String(seed), String(SECS), outf], { cwd: GAME, env: process.env });
  let err = '';
  ch.stderr.on('data', (b) => { err += b; }); ch.stdout.on('data', (b) => { err += b; });
  ch.on('close', () => {
    if (process.env.TRACE || process.env.WATCH) process.stderr.write(err);
    try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ scene: sc, seed, err: err.slice(-1500) }); }
  });
});
const jobs = [];
for (const sc of scenes) for (const sd of SEEDS) jobs.push(one(sc, sd));
const res = await Promise.all(jobs);
let bad = false;
const sum = {};
for (const r of res) {
  if (r.err) { console.log(`${r.scene} seed ${r.seed}: did not run\n${r.err}`); bad = true; continue; }
  const worst = Math.max(...r.per.map((p) => p.worst)), frozen = Math.max(...r.per.map((p) => p.frozen || 0)), tot = r.per.reduce((s, p) => s + p.total, 0), arr = r.per.filter((p) => p.arr >= 0).length;
  const W = r.per.reduce((a, p) => (p.worst > a.worst ? p : a), r.per[0]);
  console.log(`${r.scene} seed ${r.seed}: ${arr} of ${r.n} got there${r.allT >= 0 ? ` (all by ${r.allT.toFixed(0)} s)` : ''}; longest stuck ${worst.toFixed(1)} s (${W.m}${W.at ? ` at ${W.at.x},${W.at.z} t ${W.at.t}` : ''}), stuck ${tot.toFixed(0)} s in all; longest with nothing moving for it ${frozen.toFixed(1)} s; bodies overlapped ${r.R.clash.toFixed(1)} s (${r.R.clashN} times)`);
  for (const p of r.per) if (p.end) console.log(`  not there: ${p.m} ended ${p.end.x},${p.end.z}, ${p.end.short} m short of ${p.end.g.join(',')} (${p.end.state}; ${p.end.steps || 'no steps'}; in its way ${p.end.blocker})`);
  const S = sum[r.scene] || (sum[r.scene] = { runs: 0, n: 0, arr: 0, worst: 0, frozen: 0, tot: 0, clash: 0, allT: [] });
  S.runs++; S.n += r.n; S.arr += arr; S.worst = Math.max(S.worst, worst); S.frozen = Math.max(S.frozen, frozen); S.tot += tot; S.clash += r.R.clash; S.allT.push(r.allT);
}
for (const [sc, S] of Object.entries(sum)) {
  console.log(`${sc} all (${S.runs} runs of ${SECS} s): ${S.arr} of ${S.n} got there; longest stuck ${S.worst.toFixed(1)} s; stuck ${S.tot.toFixed(0)} s in all; longest with nothing moving for it ${S.frozen.toFixed(1)} s; bodies overlapped ${S.clash.toFixed(1)} s`);
  if (MAXS !== null && S.worst > +MAXS) { console.log(`FAIL ${sc}: a machine stuck ${S.worst.toFixed(1)} s (most ${MAXS})`); bad = true; }
  if (MAXF !== null && S.frozen > +MAXF) { console.log(`FAIL ${sc}: a machine stuck ${S.frozen.toFixed(1)} s with nothing moving for it (most ${MAXF})`); bad = true; }
  if (MINA !== null && S.arr < +MINA * S.n) { console.log(`FAIL ${sc}: ${S.arr} of ${S.n} got there (at least ${Math.ceil(+MINA * S.n)})`); bad = true; }
  if (MAXC !== null && S.clash > +MAXC) { console.log(`FAIL ${sc}: bodies overlapped ${S.clash.toFixed(1)} s (most ${MAXC})`); bad = true; }
}
if (argv.includes('--json')) console.log(JSON.stringify(res));
process.exit(bad ? 1 : 0);
