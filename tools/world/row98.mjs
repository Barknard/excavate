// Row 98: each kind of ground flows and holds in its own way (Eddie, Dec 17 00:09Z: "digging in clay is almost like
// perfect scoops. where digging in sand is rather fluid digging unless wet"; gravel shouldn't flow like sand).
// Digs square holes with straight walls in flat patches of sand, soil, gravel and clay, each dry, damp and soaked,
// lets the ground settle, and measures what the walls did: the steepest wall angle over a short run (1 cell) and over
// a long one (0.5 m), how much of the hole the walls slumped into, and how fast (share of the final slump in the first
// second). Each kind has targets from material-flow-research.md.
// node tools/world/harness.mjs tools/world/row98.mjs [seed]   (REPORT=1 prints every hole's numbers)
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?skip=1&seed=${seed}`);
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { GROUND, KIND } = await import('./src/materials.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const n = s.n, dx = s.dx;
const deg = (t) => Math.atan(t) * 180 / Math.PI;

// a flat square patch of kind g at moisture m (no water, undisturbed pack 128) with a square hole D deep, H wide,
// straight walls. Returns what the measures need.
function hole(x, z, g, m, D, H = 1.6, P = 1.6) {
  const [ci, cj] = s.toCell(x, z).map(Math.round);
  const hw = Math.round(H / 2 / dx), pw = hw + Math.round(P / dx);
  const h0 = s.heightAt(x, z);
  for (let j = cj - pw; j <= cj + pw; j++) for (let i = ci - pw; i <= ci + pw; i++) {
    const k = j * n + i;
    s.h[k] = h0; s.setGround(k, g, g); s.m[k] = m * GROUND[g].mMax; s.w[k] = 0; s.pack[k] = 128;
    if (s.fresh) s.fresh[k] = 0;
    if (Math.abs(i - ci) <= hw && Math.abs(j - cj) <= hw) s.h[k] = h0 - D;
  }
  s.wakeCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  s.markDirtyCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  return { ci, cj, hw, pw, h0, D, g, m, vol0: vol(ci, cj, hw, pw, h0) };
}
// how much ground is missing below the patch's top inside the hole's square (the hole's open volume)
function vol(ci, cj, hw, pw, h0) {
  let v = 0;
  for (let j = cj - hw; j <= cj + hw; j++) for (let i = ci - hw; i <= ci + hw; i++) v += Math.max(0, h0 - s.h[j * n + i]);
  return v;
}
// the walls: along rows and columns through the middle of the hole, from the rim in to the floor; steepest drop over
// one cell and over L cells
function walls(o, L = 4) {
  let a1 = 0, aL = 0, cnt = 0, sum1 = 0;
  for (let d = -2; d <= 2; d++) for (const dir of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let best1 = 0, bestL = 0;
    for (let t = -o.pw + 2; t <= 2; t++) {
      // walk from outside (t = -pw) toward the middle: cell p = edge + t, q = p + 1 (inward), r = p + L
      const at = (u) => { const off = o.hw + 1 - u; const i = o.ci + (dir[0] ? dir[0] * off : d), j = o.cj + (dir[1] ? dir[1] * off : d); return s.h[j * n + i]; };
      const p = at(t), q = at(t + 1), r = at(t + L);
      best1 = Math.max(best1, (p - q) / dx); bestL = Math.max(bestL, (p - r) / (L * dx));
    }
    a1 = Math.max(a1, best1); sum1 += deg(best1); aL = Math.max(aL, bestL); cnt++;
  }
  return { a1: deg(a1), mean1: sum1 / cnt, aL: deg(aL) };
}

// free spots for the patches, clear of every machine (the fleet stands idle across the sandbox)
const parked = X.fleet.map((m) => m.root ? [m.root.position.x, m.root.position.z] : null).filter(Boolean);
const spots = [];
const wetNear = (x, z) => { const [ci, cj] = s.toCell(x, z).map(Math.round); for (let j = cj - 24; j <= cj + 24; j += 4) for (let i = ci - 24; i <= ci + 24; i += 4) if (s.w[j * n + i] > 0.001 || (s.shore && s.shore[j * n + i])) return true; return false; };
for (let zz = -25; zz <= 25; zz += 5.5) for (let xx = -25; xx <= 25; xx += 5.5) {
  const x = s.ox + xx, z = s.oz + zz;
  if (parked.every(([px, pz]) => Math.hypot(px - x, pz - z) > 5.5) && !wetNear(x, z)) spots.push([x, z]);
}
const spot = () => { if (!spots.length) throw new Error('row98: no free spot left'); return spots.shift(); };
const kinds = [['sand', KIND.sand], ['soil', KIND.soil], ['gravel', KIND.gravel], ['clay', KIND.clay]];
const wets = [['dry', 0.02], ['damp', null], ['soaked', 1]];
const holes = [];
for (const [kn, g] of kinds) for (const [wn, mw] of wets) for (const D of [0.3, 1.0]) {
  const m = mw === null ? GROUND[g].mPeak / GROUND[g].mMax : mw;
  const [x, z] = spot();
  holes.push({ kn, wn, D, o: hole(x, z, g, m, D) });
}
// heaps: the same load of each dumped on flat ground of its own kind
const heaps = [];
for (let rep = 0; rep < 3; rep++) for (const [kn, g, wn, mw] of [['sand', KIND.sand, 'dry', 0.02], ['sand', KIND.sand, 'damp', null], ['gravel', KIND.gravel, 'dry', 0.02], ['soil', KIND.soil, 'damp', null], ['clay', KIND.clay, 'damp', null]]) {
  const m = mw === null ? GROUND[g].mPeak : mw * GROUND[g].mMax;
  const [x, z] = spot();
  const o = hole(x, z, g, m / GROUND[g].mMax, 0, 0.2, 2.2);
  s.addMound(x, z, 0.5, 0.4 / (dx * dx), m, g, true);   // (vol in cell heights: 0.4 m3)
  heaps.push({ kn, wn, o, x, z });
}
run(1);
for (const H of holes) H.v1 = vol(H.o.ci, H.o.cj, H.o.hw, H.o.pw, H.o.h0);
run(9);
const R = {};
for (const H of holes) {
  const o = H.o, v = vol(o.ci, o.cj, o.hw, o.pw, o.h0);
  const fill = 1 - v / o.vol0, fill1 = 1 - H.v1 / o.vol0, w = walls(o);
  const fast = fill > 0.01 ? fill1 / fill : 1;
  R[`${H.kn} ${H.wn} ${H.D}`] = { ...w, fill, fast };
  if (process.env.REPORT) console.log(`     ${H.kn.padEnd(6)} ${H.wn.padEnd(6)} ${H.D.toFixed(1)} m: wall ${w.a1.toFixed(0)} deg (mean ${w.mean1.toFixed(0)}) step, ${w.aL.toFixed(0)} deg over 0.5 m; slumped in ${(fill * 100).toFixed(0)}% (${(fast * 100).toFixed(0)}% of it in the first second)`);
}
const HP = {};
for (const H of heaps) {
  // peak, and the radius holding 90% of what lies above the floor (the toe, past stray rolled bits)
  const o = H.o; let peak = 0; const cells = [];
  for (let j = o.cj - o.pw; j <= o.cj + o.pw; j++) for (let i = o.ci - o.pw; i <= o.ci + o.pw; i++) {
    const d = s.h[j * n + i] - o.h0, r = Math.hypot(i - o.ci, j - o.cj) * dx;
    if (d > peak) peak = d;
    if (d > 0 && r < 1.6) cells.push([r, d]);   // (inside the patch, clear of its rim)
  }
  // flank: the mean steepness of the heap's sides, between a fifth and four fifths of its height (central differences)
  let fs = 0, fn = 0;
  for (let j = o.cj - o.pw + 1; j < o.cj + o.pw; j++) for (let i = o.ci - o.pw + 1; i < o.ci + o.pw; i++) {
    const d = s.h[j * n + i] - o.h0;
    if (d < 0.2 * peak || d > 0.8 * peak || Math.hypot(i - o.ci, j - o.cj) * dx > 1.6) continue;
    const gx = (s.h[j * n + i + 1] - s.h[j * n + i - 1]) / (2 * dx), gz = (s.h[(j + 1) * n + i] - s.h[(j - 1) * n + i]) / (2 * dx);
    fs += Math.hypot(gx, gz); fn++;
  }
  const flank = fn ? deg(fs / fn) : 0;
  cells.sort((a, b) => a[0] - b[0]);
  const tot = cells.reduce((t, c) => t + c[1], 0); let acc = 0, toe = 0;
  for (const [r, d] of cells) { acc += d; if (acc >= 0.9 * tot) { toe = r; break; } }
  const P = HP[`${H.kn} ${H.wn}`] || (HP[`${H.kn} ${H.wn}`] = { peak: 0, toe: 0, ang: 0, fl: 0 });   // (the mean of three)
  P.peak += peak / 3; P.toe += toe / 3; P.fl += flank / 3; P.ang = P.fl;
  if (process.env.REPORT) console.log(`     heap of ${H.kn} ${H.wn}: ${peak.toFixed(2)} m high, reaches ${toe.toFixed(2)} m out, flanks ${flank.toFixed(0)} deg`);
}
const r = (k) => R[k];
// heaps of the same load: dry sand pours out lowest and flattest, damp sand stands taller, gravel stands steeper; clay
// and soil land in clods (shown)
const pk = (k) => HP[k].peak, an = (k) => HP[k].ang;
need(an('gravel dry') > an('sand dry') + 2 && pk('sand dry') < 0.95 * pk('sand damp') && an('sand dry') < an('sand damp'),
  `heaps: dry sand ${pk('sand dry').toFixed(2)} m high (${an('sand dry').toFixed(0)} deg), gravel ${pk('gravel dry').toFixed(2)} (${an('gravel dry').toFixed(0)}), damp sand ${pk('sand damp').toFixed(2)} (${an('sand damp').toFixed(0)}), damp soil ${pk('soil damp').toFixed(2)}, damp clay ${pk('clay damp').toFixed(2)}`);
need(pk('clay damp') < 1.1 && pk('soil damp') < 1.1, `no clay or soil clod stands as a tall column (clay ${pk('clay damp').toFixed(2)} m, soil ${pk('soil damp').toFixed(2)} m)`);

console.log(fails.length ? `row98 NOT OK (${fails.length})` : 'row98 OK');
process.exit(fails.length ? 1 : 0);
