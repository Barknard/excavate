// Row 73/74 water check: poured water runs downhill and lies level in what holds it, with no lumps.
// A flat-floored pit gets a little water poured in one corner: it has to spread over the whole floor and lie flat
// (shallow water is where the old rules made it cling in beads). A gently sloping closed trench gets water poured
// at its top end: it has to run to the bottom and gather there, leaving the top only damp, with no humps on the way.
// node tools/world/harness.mjs tools/nature/row74.mjs [seed]
import { boot } from './boot.mjs';
import { GROUND } from './src/materials.js';
const seed = +(process.argv[2] || 7);
const { X, run } = await boot('?skip=1', { fixedDice: seed });
if (X.weather) { X.weather.set('clear', true); X.weather.left = 1e9; }
const S = X.sand, n = S.n, dx = S.dx, bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
const cell = (x, z) => S.toCell(x, z).map(Math.round);
const K = (i, j) => j * n + i;
// carve a box of cells, floor height f(i, j), walls left as they are (the ground round it is raised into a wall if it is lower). The box and a ring round
// it are held as they are (rock, so the walls don't slump in) and lined with soaked clay (so it is the water's own
// flow that is measured, not the sand drinking it)
const CLAY = GROUND.findIndex((g) => g.name === 'clay');
if (!S.rock) S.rock = new Float32Array(n * n).fill(-1e9);
const carve = (x0, z0, x1, z1, f) => {
  const [i0, j0] = cell(x0, z0), [i1, j1] = cell(x1, z1);
  let top = -1e9;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = K(i, j); S.h[k] = f(i, j); S.w[k] = 0; top = Math.max(top, S.h[k]); }
  for (let j = j0 - 4; j <= j1 + 4; j++) for (let i = i0 - 4; i <= i1 + 4; i++) {
    const k = K(i, j), inside = i >= i0 && i <= i1 && j >= j0 && j <= j1;
    if (!inside) { S.h[k] = Math.max(S.h[k], top + 0.5); S.w[k] = 0; }   // a wall all round, half a unit over the floor
    S.rock[k] = S.h[k]; S.setGround(k, CLAY); S.m[k] = GROUND[CLAY].mMax; }
  S.markDirtyCells(i0 - 5, j0 - 5, i1 + 5, j1 + 5); S.wakeCells(i0 - 6, j0 - 6, i1 + 6, j1 + 6);
  return [i0, j0, i1, j1];
};
run(1);
const half = S.size / 2, base = S.heightAt(0, 0);
console.log('box', S.size.toFixed(1), 'cells', n, 'dx', dx.toFixed(3), 'sand at middle', base.toFixed(2));
// 1. the pit: 3 x 3, floor 0.7 down, water for 4 cm poured in its corner
const px = -half * 0.45, pz = half * 0.45, floor = base - 0.7;
const [a0, b0, a1, b1] = carve(px - 1.5, pz - 1.5, px + 1.5, pz + 1.5, () => floor);
const cells = (a1 - a0 + 1) * (b1 - b0 + 1);
S.addWater(px - 1.1, pz - 1.1, 0.35, cells * 0.04);   // (addWater's amount is depth summed over the cells it lands on)
// 2. the trench: 10 long, 1 wide, closed at both ends, its floor falling 2 cm a unit
const tz = -half * 0.45, tx0 = -half * 0.6, tx1 = tx0 + 10, tb = base - 0.4;
const [c0, , c1] = carve(tx0, tz - 0.5, tx1, tz + 0.5, (i) => tb - 0.02 * (S.toWorld(i, 0)[0] - tx0));
const tj = cell(tx0, tz)[1];   // the trench's middle row of cells, top to bottom: [surface, depth]
const prof = () => { const out = []; for (let i = c0; i <= c1; i++) { const k = K(i, tj); out.push([S.h[k] + S.w[k], S.w[k]]); } return out; };
let reached = -1;
for (let t = 0; t < 40; t += 0.5) {
  if (t < 20) S.addWater(tx0 + 0.5, tz, 0.3, 1.0);
  run(0.5);
  if (reached < 0 && S.w[K(c1, tj)] > 0.01) reached = t + 0.5;
}
// the pit: is the floor covered, and does the water lie flat?
let wet = 0, cnt = 0, lo = 1e9, hi = -1e9, lumps = 0;
for (let j = b0 + 2; j <= b1 - 2; j++) for (let i = a0 + 2; i <= a1 - 2; i++) {
  const k = K(i, j), s = S.h[k] + S.w[k]; cnt++;
  if (S.w[k] > 0.004) wet++;
  lo = Math.min(lo, s); hi = Math.max(hi, s);
  const nbm = (S.h[k - 1] + S.w[k - 1] + S.h[k + 1] + S.w[k + 1] + S.h[k - n] + S.w[k - n] + S.h[k + n] + S.w[k + n]) / 4;
  if (S.w[k] > 0.002 && s - nbm > 0.004) lumps++;
}
console.log(`pit: ${wet} of ${cnt} floor cells wet, surface ${(lo - floor).toFixed(3)} .. ${(hi - floor).toFixed(3)} over the floor, ${lumps} lumps`);
ok(wet >= cnt * 0.97, `the water spread over the pit's floor (${(100 * wet / cnt).toFixed(0)}% covered)`);
ok(hi - lo < 0.012, `it lies flat (surface varies ${((hi - lo) * 100).toFixed(1)} cm)`);
ok(lumps === 0, `no lumps in it (${lumps})`);
// the trench
const p = prof(), m = p.length, q = Math.floor(m / 4);
let humps = 0;
// (a hump: water standing higher than the water just above it, both of it more than a film; where a pool's edge meets
// the damp film above it the pool can stand over the film, as real water does)
const hat = [];
for (let k = 1; k < m; k++) if (p[k][1] > 0.01 && p[k - 1][1] > 0.01 && p[k][0] > p[k - 1][0] + 0.004) { humps++; hat.push(k); }
const topW = Math.max(...p.slice(0, q).map((v) => v[1])), botW = Math.min(...p.slice(m - q).map((v) => v[1]));
const botS = p.slice(m - q).filter((v) => v[1] > 0.004).map((v) => v[0]), flat = botS.length ? Math.max(...botS) - Math.min(...botS) : 1;
console.log('trench depths top to bottom (cm):', p.filter((v, k) => k % 4 === 0).map((v) => (v[1] * 100).toFixed(1)).join(' '));
ok(reached >= 0, `the water ran down the trench to its end (${reached} s)`);
ok(topW < 0.012, `and left the top of it only damp (${(topW * 100).toFixed(1)} cm left)`);
ok(botW > 0.02 && flat < 0.008, `it gathered in the bottom and lies level there (${(botW * 100).toFixed(1)} cm, surface varies ${(flat * 100).toFixed(1)} cm)`);
ok(humps === 0, `no humps along the way (${humps}${hat.length ? ' at cells ' + hat.join(' ') : ''})`);
console.log('acct', ['waterTotal','poured','soaked','dried','lost','seeped','seaOut'].map((f) => f + '=' + (+S[f] || 0).toFixed(2)).join(' '));
console.log(bad.length ? `${bad.length} FAILED` : 'all row 74 checks passed');
process.exit(bad.length ? 1 : 0);
