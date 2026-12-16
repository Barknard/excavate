// Row 70 (Lane C): machines beside cliffs and boulders in the Nature Preserve. Eddie: "some machines are getting stuck
// on cliff or rock. that needs to be accounted for in routing and navigation". Each machine is set down a few metres
// from a boulder or at the foot of a cliff, facing it, and sent to a spot on the far side, so the straight way runs
// into it. It passes when no machine stands stuck (a drive under way, not a third of a metre moved) for more than
// LIMIT seconds; it prints where each one got to and the foreman's stuck log.
// node tools/world/harness.mjs tools/stuckcheck.mjs [seed] [secs]       (GAME=<dir> to run it on another checkout)
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 7), SECS = +(process.argv[3] || 25), LIMIT = 5;
const { X, frame, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
const s = X.sand, G = s.ground;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { moverOf } = await import('./src/ground.js');
const V = X.excavator.root.position.constructor;
const g = {};
const kinds = ['dumptruck', 'loader', 'bulldozer', 'excavator', 'grader', 'skidsteer', 'pickup', 'roller'];
const ms = [];
for (const k of kinds) { const m = X.fleet.find((o) => o.kind === k && o.root && o.goTo && !ms.includes(o)); if (m) ms.push(m); }

// candidate spots: boulders (the flora's own list) and cliff faces (steeper than any pile stands), near the window
const cands = [];
const B = s.bound - 8, R = +(process.env.R || 60);   // round the yard, where the machines start (the sim window follows them)
const bo = s.ground.flora && s.ground.flora.kinds && s.ground.flora.kinds.boulder && s.ground.flora.kinds.boulder.items;
if (bo) for (let q = 0; q < bo.n; q++) if (bo.alive[q] && Math.hypot(bo.x[q], bo.z[q]) < R) cands.push({ kind: 'boulder', x: bo.x[q], z: bo.z[q], ux: null });
for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) {
  const x = i, z = j;
  if (Math.abs(x) > B || Math.abs(z) > B) continue;
  G.at(x, z, g);
  if (g.on && g.slope > 1.05 && g.water < 0.05) { const l = g.slope; cands.push({ kind: 'cliff', x, z, ux: g.sx / l, uz: g.sz / l }); }
}
// shuffle with the seed, then one spot each, boulder and cliff in turn, each well apart from the others
let sd = seed; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
cands.sort(() => rnd() - 0.5);
const used = [], tests = [];
for (const m of ms) {
  const mv = moverOf(m), want = tests.length % 2 ? 'cliff' : 'boulder';
  const order = cands.filter((c) => c.kind === want).concat(cands.filter((c) => c.kind !== want));
  for (const c of order) {
    if (used.some((u) => Math.hypot(u.x - c.x, u.z - c.z) < 16)) continue;
    // from the low side (cliff) or any open side (boulder), a few metres off, facing it; the goal well past it
    let ux = c.ux, uz = c.uz;
    if (ux === null) { const a = rnd() * Math.PI * 2; ux = Math.sin(a); uz = Math.cos(a); }
    const off = (m.radius || 1.6) + 2.2;
    const sx = c.x - ux * off, sz = c.z - uz * off, gx = c.x + ux * 7, gz = c.z + uz * 7;
    if (Math.abs(gx) > B || Math.abs(gz) > B) continue;
    G.at(sx, sz, g);
    if (!g.on || g.obstacle || g.slope > mv.maxSlope * 0.6 || g.water > 0.02 || G.cost(sx, sz, mv) === Infinity) continue;
    used.push(c);
    tests.push({ m, c, sx, sz, gx, gz, h: Math.atan2(ux, uz) });
    break;
  }
}
// everyone else out of the way; then one machine at a time (the sim window follows the machine being watched; machines
// outside it stand still), set down, sent off and watched for SECS
for (const m of X.fleet) if (m.root && !tests.some((t) => t.m === m)) { m.steps && (m.steps.length = 0); m.orders && (m.orders.length = 0); }
const P = X.preserve, dt = 1 / 60, T0 = Date.now();
for (const t of tests) {
  const m = t.m;
  if (process.env.ONLY && m.kind !== process.env.ONLY) { t.w = { worst: 0 }; t.end = { x: t.gx, z: t.gz }; continue; }
  m.root.position.set(t.sx, s.heightAt(t.sx, t.sz), t.sz); m.heading = t.h;
  if (m.steps) m.steps.length = 0;
  if (P && P.cam) P.cam.follow = m;
  run(1.5);   // the window comes over
  m.root.position.set(t.sx, s.heightAt(t.sx, t.sz), t.sz); m.heading = t.h;
  m.goTo(new V(t.gx, 0, t.gz));
  const w = t.w = { x: t.sx, z: t.sz, st: 0, worst: 0, at: null };
  for (let i = 0, n = Math.round(SECS * 60); i < n; i++) {
    frame();
    const p = m.root.position, st = m.steps && m.steps[0];
    if (process.env.VERBOSE && i % 180 === 0) console.log(`  ${m.kind} t ${i / 60}: ${m.state} ${m.steps ? m.steps.map((q) => q.k + (q.backout ? '<' : '') + (q.noRoute ? '!' : '')).join(' ') : '-'} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    const driving = st && st.k === 'drive' && !st.hold;
    if (!driving || Math.hypot(p.x - w.x, p.z - w.z) > 0.35) { w.x = p.x; w.z = p.z; w.st = 0; continue; }
    if ((w.st += dt) > w.worst) { w.worst = w.st; w.at = { x: +p.x.toFixed(1), z: +p.z.toFixed(1) }; }
  }
  t.end = { x: m.root.position.x, z: m.root.position.z };
}
if (process.env.VERBOSE) console.log(`${((Date.now() - T0) / 1000).toFixed(0)} s real`);
let bad = 0;
for (const t of tests) {
  const m = t.m, w = t.w, p = t.end;
  const left = Math.hypot(p.x - t.gx, p.z - t.gz), ok = w.worst <= LIMIT;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${(m.label || m.kind).padEnd(16)} by a ${t.c.kind.padEnd(7)}: longest stuck ${w.worst.toFixed(1)} s${w.at ? ` at ${w.at.x},${w.at.z}` : ''}; ${left.toFixed(1)} m short of the far side (from ${Math.hypot(t.sx - t.gx, t.sz - t.gz).toFixed(1)})`);
}
const F = X.fleet.foreman;
if (F && F.stats.unstuck) console.log(`stuck and backed out: ${F.stats.stuck || 0}${F.stats.unstuck.length ? ' (' + F.stats.unstuck.map((u) => `${u.m} ${u.cause}`).join(', ') + ')' : ''}`);
console.log(`stuckcheck seed ${seed}: ${tests.length} machines (${tests.filter((t) => t.c.kind === 'boulder').length} by boulders, ${tests.filter((t) => t.c.kind === 'cliff').length} by cliffs), ${bad} stuck over ${LIMIT} s`);
if (tests.length < 4) { console.log('FAIL fewer than four machines could be set down by a cliff or boulder'); process.exit(1); }
process.exit(bad ? 1 : 0);
