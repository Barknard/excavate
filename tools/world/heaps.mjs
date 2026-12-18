// Row 98 follow-up (Eddie, Dec 17 02:21Z: "if cohesion is different for material, why do all my mounds look the same?").
// Dumps the same truck load of each kind of ground (sand dry, damp and soaked, soil, gravel, clay) through the real
// path: the bite is cut from ground of that kind (sand.cutBelow says what it was), the truck takes it in (receive, as a
// digger's grains do), and the truck tips it out over its tailgate as a stream of real grains (DumpTruck.pour) onto a
// flat patch of dry sand. Then it measures each heap once it has settled: how high, how far it spreads, how steep its
// sides, how lumpy its top, and how much of its top shows its own kind. Checks that the kind survives the trip and that
// the heaps differ by a clear margin, in the real order (clay steepest and lumpy, gravel wide and coarse, dry sand a
// smooth low cone, damp sand steep, soaked sand flat).
// node tools/world/harness.mjs tools/world/heaps.mjs [seed]   (REPORT=1 prints every heap)
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, frame, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: +(process.env.DICE || 1234) });
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { GROUND, KIND } = await import('./src/materials.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const n = s.n, dx = s.dx, deg = (t) => Math.atan(t) * 180 / Math.PI;
const truck = X.fleet.find((m) => m.kind === 'dumptruck');
if (!truck) { console.log('heaps NOT OK: no dump truck'); process.exit(1); }

// The sandbox's own ground: what kinds are on top and how damp each is, at the start
{
  const cnt = new Map(), wet = new Map();
  for (let k = 0; k < n * n; k++) { const g = s.mat[k]; cnt.set(g, (cnt.get(g) || 0) + 1); wet.set(g, (wet.get(g) || 0) + s.m[k]); }
  console.log('ground on top: ' + [...cnt].sort((a, b) => a[0] - b[0]).map(([g, c]) => `${GROUND[g].name} ${(c / (n * n) * 100).toFixed(1)}% (moisture ${(wet.get(g) / c).toFixed(2)})`).join(', '));
}

// a flat square patch of kind g at sim moisture m, half width P (m), no water, pack 128; returns its cells and level
function patch(x, z, g, m, P) {
  const [ci, cj] = s.toCell(x, z).map(Math.round), pw = Math.round(P / dx), h0 = s.heightAt(x, z);
  for (let j = cj - pw; j <= cj + pw; j++) for (let i = ci - pw; i <= ci + pw; i++) {
    const k = j * n + i;
    s.h[k] = h0; s.setGround(k, g, g); s.m[k] = m; s.w[k] = 0; s.pack[k] = 128; if (s.fresh) s.fresh[k] = 0;
  }
  s.wakeCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  s.markDirtyCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  return { ci, cj, pw, h0 };
}
// clear spots away from the parked machines and the water
const parked = X.fleet.filter((m) => m !== truck && m.root).map((m) => [m.root.position.x, m.root.position.z]);
const wetNear = (x, z) => { const [ci, cj] = s.toCell(x, z).map(Math.round); for (let j = cj - 40; j <= cj + 40; j += 4) for (let i = ci - 40; i <= ci + 40; i += 4) { if (i < 0 || j < 0 || i >= n || j >= n) continue; if (s.w[j * n + i] > 0.001 || (s.shore && s.shore[j * n + i])) return true; } return false; };
// (flat sand all round, so the patch has no walls of other ground to slump in from)
const flatSand = (x, z, P) => { const [ci, cj] = s.toCell(x, z).map(Math.round), pw = Math.round(P / dx); let lo = 1e9, hi = -1e9; for (let j = cj - pw; j <= cj + pw; j++) for (let i = ci - pw; i <= ci + pw; i++) { if (i < 0 || j < 0 || i >= n || j >= n) return false; const k = j * n + i; if (s.mat[k] !== 0) return false; lo = Math.min(lo, s.h[k]); hi = Math.max(hi, s.h[k]); } return hi - lo < 0.4; };
const spots = [];
for (let zz = -27; zz <= 27; zz += 9) for (let xx = -27; xx <= 27; xx += 9) {
  const x = s.ox + xx, z = s.oz + zz;
  if (parked.every(([px, pz]) => Math.hypot(px - x, pz - z) > 6) && !wetNear(x, z) && flatSand(x, z, 4.5)) spots.push([x, z]);
}

const LOAD = truck.capacity;   // one full truck
const cases = [
  ['clay', 'damp', KIND.clay, GROUND[KIND.clay].mPeak * GROUND[KIND.clay].mMax],
  ['gravel', 'dry', KIND.gravel, 0.02],
  ['soil', 'damp', KIND.soil, GROUND[KIND.soil].mPeak],
  ['sand', 'dry', KIND.sand, 0.02],
  ['sand', 'damp', KIND.sand, GROUND[KIND.sand].mPeak],
  ['sand', 'soaked', KIND.sand, 1],
];
const REPS = +(process.env.REPS || 3), Rsum = {}, H = {}, mo = {}, RMAX = 3.2;   // (a heap: what lies within RMAX of its middle)
const spots0 = spots.slice();
for (let rep = 0; rep < REPS; rep++) {
  const free = spots0.slice(), here = {};
  for (const [kn, wn, g, m] of cases) {
    if (!free.length) { console.log('heaps NOT OK: no free spot left'); process.exit(1); }
    const [x, z] = free.shift();
    // the bite: cut from a patch of that kind (what a bucket does) and see what the ground says it was
    const src = patch(x, z, g, m, 1);
    mo.mat = -1; s.cutBelow(x, z, 0.6, src.h0 - 0.3, 40, mo);
    const bitKind = mo.mat, bitWet = mo.v;
    // the heap's ground: flat dry sand all round
    const o = patch(x, z, KIND.sand, 0.02, 4);
    // the truck takes the load in (as grains from a digger arrive: takeGrain -> receive with the bite's kind) ...
    truck.load = 0; truck.loadMoist = 0; truck.receive(LOAD, bitWet, bitKind);
    const loadKind = truck.loadMat;
    // ... backs up with its tailgate over the spot and tips it out (its own plan: bed up 2.4 s, hold, down 2 s)
    truck.root.position.set(x, s.heightAt(x, z + 3.6), z + 3.6); truck.heading = 0; truck.root.rotation.y = 0;
    truck.orders = []; truck.target = null;
    const dt = 1 / 60;
    for (let t = 0; t < 2.4; t += dt) { truck.tilt = 0.95 * (1 - Math.cos(Math.PI * t / 2.4)) / 2; truck.pour(dt); frame(); }
    for (let t = 0; t < 8 && truck.load > 0; t += dt) { truck.tilt = 0.95; truck.pour(dt); frame(); }
    for (let t = 0; t < 2; t += dt) { const k = t / 2; truck.tilt = 0.95 * (1 - (1 - Math.cos(Math.PI * k)) / 2); truck.pour(dt, k > 0.4 ? 4 : 1.5); frame(); }
    truck.tilt = 0; truck.load = 0;
    truck.root.position.set(s.ox + 30, truck.root.position.y, s.oz);   // (out of the way of the next one)
    here[`${kn} ${wn}`] = { kn, wn, g, o, bitKind, loadKind };
  }
  run(10);   // let every heap settle
  for (const key in here) {
    const { o, g } = here[key];
    // its middle (where most of it lies, near the tailgate), then everything within RMAX of that
    let tot = 0, cx = 0, cz = 0;
    for (let j = o.cj - o.pw + 1; j < o.cj + o.pw; j++) for (let i = o.ci - o.pw + 1; i < o.ci + o.pw; i++) {
      const d = s.h[j * n + i] - o.h0; if (d <= 0.005 || Math.hypot(i - o.ci, j - (o.cj + 0.9 / dx)) * dx > 2.6) continue;
      tot += d; cx += d * i; cz += d * j;
    }
    cx /= tot; cz /= tot;
    const cells = []; let peak = 0, area = 0, skirt = 0, own = 0, ownN = 0, rough = 0, rn = 0, fs = 0, fn = 0;
    for (let j = o.cj - o.pw + 1; j < o.cj + o.pw; j++) for (let i = o.ci - o.pw + 1; i < o.ci + o.pw; i++) {
      const k = j * n + i, d = s.h[k] - o.h0; if (d <= 0.005 || Math.hypot(i - cx, j - cz) * dx > RMAX) continue;
      if (d > peak) peak = d;
      cells.push([Math.hypot(i - cx, j - cz) * dx, d]);
      if (d > 0.02) area += dx * dx;
      if (d > 0.05) { ownN++; if (s.mat[k] === g) own++; }
      if (d < 0.06) skirt += dx * dx;   // the thin spread round its foot
      // lumpiness: how far a cell sits off the mean of its four neighbours (the top's clods and grains)
      if (d > 0.05) { rough += Math.abs(s.h[k] - (s.h[k - 1] + s.h[k + 1] + s.h[k - n] + s.h[k + n]) / 4); rn++; }
    }
    for (let j = o.cj - o.pw + 1; j < o.cj + o.pw; j++) for (let i = o.ci - o.pw + 1; i < o.ci + o.pw; i++) {
      // flank: the mean steepness of its sides between a fifth and four fifths of its peak's height
      const k = j * n + i, d = s.h[k] - o.h0; if (d < 0.2 * peak || d > 0.8 * peak || Math.hypot(i - cx, j - cz) * dx > RMAX) continue;
      const gx = (s.h[k + 1] - s.h[k - 1]) / (2 * dx), gz = (s.h[k + n] - s.h[k - n]) / (2 * dx); fs += Math.hypot(gx, gz); fn++;
    }
    cells.sort((a, b) => a[0] - b[0]);
    tot = cells.reduce((t, c) => t + c[1], 0);
    let acc = 0, toe = 0; for (const [r, d] of cells) { acc += d; if (acc >= 0.9 * tot) { toe = r; break; } }
    const r = { peak, toe, area, skirt, flank: fn ? deg(fs / fn) : 0, rough: rn ? rough / rn * 1000 : 0, own: ownN ? own / ownN : 0 };
    const S = Rsum[key] || (Rsum[key] = { peak: 0, toe: 0, area: 0, skirt: 0, flank: 0, rough: 0, own: 0 });
    // (every measure, how much of the top shows its kind too, is the mean of the REPS pours: one lumpy clay pour can
    // leave a fifth of its top as the sand between its lumps, so a single pour is no fair reading)
    for (const f in r) S[f] += r[f] / REPS;
    if (!H[key] || here[key].bitKind !== g || here[key].loadKind !== g) H[key] = here[key];   // (keep any that went astray)
  }
}
const R = Rsum;
for (const key in R) {
  const r = R[key], h = H[key];
  console.log(`     ${key.padEnd(11)} bite ${GROUND[h.bitKind]?.name ?? h.bitKind} -> truck ${GROUND[h.loadKind]?.name ?? h.loadKind}: ${r.peak.toFixed(2)} m high, 90% within ${r.toe.toFixed(2)} m, covers ${r.area.toFixed(1)} m2 (thin foot ${r.skirt.toFixed(1)}), flanks ${r.flank.toFixed(0)} deg, lumps ${r.rough.toFixed(1)} mm, ${(r.own * 100).toFixed(0)}% of its top shows ${GROUND[h.g].name}`);
}
// the kind survives: what was cut is what the truck carries is what lands
for (const key in H) { const h = H[key]; need(h.bitKind === h.g && h.loadKind === h.g && R[key].own > 0.8, `${key}: cut as ${GROUND[h.bitKind]?.name}, carried as ${GROUND[h.loadKind]?.name}, ${(R[key].own * 100).toFixed(0)}% of the heap's top shows it`); }
const A = (k) => R[k].area, P = (k) => R[k].peak, T = (k) => R[k].toe, F = (k) => R[k].flank, L = (k) => R[k].rough;
if (!process.env.MEASURE) {
  // the order is real; the margins are a toy's, big enough to see at a glance from the game's camera
  need(P('clay damp') > 1.1 * P('sand dry') && F('clay damp') > F('sand dry') + 8, `clay stands well above dry sand (${P('clay damp').toFixed(2)} vs ${P('sand dry').toFixed(2)} m, flanks ${F('clay damp').toFixed(0)} vs ${F('sand dry').toFixed(0)} deg)`);
  need(L('clay damp') > 1.5 * L('sand dry') && L('soil damp') > 1.3 * L('sand dry'), `clay and soil land lumpy, dry sand smooth (lumps clay ${L('clay damp').toFixed(1)}, soil ${L('soil damp').toFixed(1)}, dry sand ${L('sand dry').toFixed(1)} mm)`);
  need(F('gravel dry') > F('sand dry') + 4 && P('gravel dry') > 1.1 * P('sand dry') && L('clay damp') > 1.2 * L('gravel dry'), `gravel stands steeper than dry sand and keeps an even face where clay is lumpy (${F('gravel dry').toFixed(0)} vs ${F('sand dry').toFixed(0)} deg, ${P('gravel dry').toFixed(2)} vs ${P('sand dry').toFixed(2)} m; lumps ${L('gravel dry').toFixed(1)} vs clay ${L('clay damp').toFixed(1)} mm)`);
  need(P('sand damp') > 1.12 * P('sand dry') && F('sand damp') > F('sand dry') + 5, `damp sand stands taller and steeper than dry (${P('sand damp').toFixed(2)} vs ${P('sand dry').toFixed(2)} m, ${F('sand damp').toFixed(0)} vs ${F('sand dry').toFixed(0)} deg)`);
  need(P('sand soaked') < 0.75 * P('sand dry') && A('sand soaked') > 1.12 * A('sand dry'), `soaked sand slumps low and wide (${P('sand soaked').toFixed(2)} vs dry ${P('sand dry').toFixed(2)} m high, covers ${A('sand soaked').toFixed(1)} vs ${A('sand dry').toFixed(1)} m2)`);
}
console.log(fails.length ? `heaps NOT OK (${fails.length})` : 'heaps OK');
process.exit(fails.length ? 1 : 0);
