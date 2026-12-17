// Row 71: wet ground states. Damp sand is firm, soaked sand goes soupy; soaked soil is mud; clay takes water slowly
// to a limit (the rest stands on it) and then goes slick; damp ground packs best under a wheel; and the route query
// (row 70) charges wheels more for wet ground than tracks.
// node tools/world/harness.mjs tools/world/row71.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?skip=1&seed=${seed}`);
const s = X.sand, G = s.ground;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { feelOf, packEase, GROUND } = await import('./src/materials.js');
const { moverOf } = await import('./src/ground.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const f = (g, m, p) => feelOf(g, m, p, {});
const SAND = 0, SOIL = 1, CLAY = 3, SNOW = 4;

// 1. the feel by kind and moisture
const sd = f(SAND, 0, 128), sp = f(SAND, GROUND[SAND].mPeak, 128), ss = f(SAND, 1, 128);
need(sp.firm > sd.firm + 0.15 && ss.firm < sp.firm - 0.3 && ss.state === 'soupy' && sp.state === 'damp' && sd.state === 'dry',
  `sand: dry firm ${sd.firm.toFixed(2)} (${sd.state}), damp ${sp.firm.toFixed(2)} (${sp.state}), soaked ${ss.firm.toFixed(2)} (${ss.state})`);
const ld = f(SOIL, 0.1, 128), ls = f(SOIL, 1, 128);
need(ls.state === 'mud' && ls.firm < 0.3 && ls.firm < ld.firm - 0.25, `soil: dry firm ${ld.firm.toFixed(2)}, soaked ${ls.firm.toFixed(2)} (${ls.state})`);
const cm = GROUND[CLAY].mMax, cs = f(CLAY, cm, 128), cd = f(CLAY, 0.1, 128);
need(cs.state === 'slick' && cs.grip < 0.3 && cd.grip > 0.8, `clay: dry grip ${cd.grip.toFixed(2)}, soaked at ${cm} grip ${cs.grip.toFixed(2)} (${cs.state})`);
need(f(SNOW, 1, 128).state === 'slush', 'soaked snow is slush');
need(packEase(SAND, GROUND[SAND].mPeak) > 3 * packEase(SAND, 0) && packEase(SAND, GROUND[SAND].mPeak) > 3 * packEase(SAND, 1),
  `sand packs ${packEase(SAND, 0).toFixed(2)} dry, ${packEase(SAND, GROUND[SAND].mPeak).toFixed(2)} damp, ${packEase(SAND, 1).toFixed(2)} soupy`);

// a flat patch of one kind at (x, z), radius r, moisture m, no water, pack 128
const n = s.n;
function patch(x, z, r, g, m, dip = 0) {
  const [ci, cj] = s.toCell(x, z), rc = r / s.dx;
  const ks = [];
  const h0 = s.heightAt(x, z);
  for (let j = Math.floor(cj - rc - 10); j <= cj + rc + 10; j++) for (let i = Math.floor(ci - rc - 10); i <= ci + rc + 10; i++) {
    const k = j * n + i;
    s.h[k] = h0; s.setGround(k, g, g); s.m[k] = m; s.pack[k] = 128;   // (the rim too, so it doesn't wash in)
    if ((i - ci) ** 2 + (j - cj) ** 2 > rc * rc) continue;
    s.h[k] = h0 - dip; s.w[k] = 0; ks.push(k);
  }
  // ...and a gentle ramp from the flattened square out to the ground round it, so the square's edge is no cliff: a
  // tall raw edge of near-limit clay slumps on its own (as it should, now that what slides off it stays wet) and its
  // collapse would reach the pool and let it out, which is not what this checks
  const e0 = rc + 10, e1 = rc + 34;
  for (let j = Math.floor(cj - e1); j <= cj + e1; j++) for (let i = Math.floor(ci - e1); i <= ci + e1; i++) {
    const di = Math.abs(i - ci), dj = Math.abs(j - cj), d = Math.max(di, dj);
    if (d <= e0 + 0.5 || d > e1) continue;
    const k = j * n + i, f = (d - e0) / (e1 - e0);
    s.h[k] = h0 + (s.h[k] - h0) * f * f * (3 - 2 * f);
  }
  s.wakeCells(Math.floor(ci - rc - 35), Math.floor(cj - rc - 35), Math.ceil(ci + rc + 35), Math.ceil(cj + rc + 35));
  s.markDirtyCells(Math.floor(ci - rc - 35), Math.floor(cj - rc - 35), Math.ceil(ci + rc + 35), Math.ceil(cj + rc + 35));
  return ks;
}
const avg = (ks, a) => ks.reduce((t, k) => t + a[k], 0) / ks.length;

// 2. packing under a wheel: damp sand packs fastest
const px = s.ox - 14, pz = s.oz - 14;
const packs = [0, GROUND[SAND].mPeak, 1].map((m, q) => {
  const ks = patch(px + q * 6, pz, 1.2, SAND, m);
  for (let t = 0; t < 5; t++) s.packAt(px + q * 6, pz, 1, 0.9, 0.3);
  return avg(ks, s.pack) - 128;
});
need(packs[1] > packs[0] * 2 && packs[1] > packs[2] * 2, `five wheel passes on sand pack it +${packs[0].toFixed(0)} dry, +${packs[1].toFixed(0)} damp, +${packs[2].toFixed(0)} soupy`);

// 3. clay under a puddle: drinks to its limit, the water stays on top, it reads slick
const cx = s.ox + 10, cz = s.oz + 8;
// a shallow dip of wet clay (just under its limit) filled with a pool: clay drinks very slowly and only to its limit, so most of the pool
// is still there after 30 s (the same pool in damp sand is nearly gone by then)
const ck = patch(cx, cz, 2.5, CLAY, 0.71, 0.25);
for (let t = 0; t < 20; t++) { s.addWater(cx, cz, 2, 6); run(1 / 30); }
const clayW0 = avg(ck, s.w);
run(30);
let mMaxSeen = 0; for (const k of ck) if (s.mat[k] === CLAY) mMaxSeen = Math.max(mMaxSeen, s.m[k]);
const clayW = avg(ck, s.w), clayM = avg(ck, s.m);
const gc = G.at(cx, cz, {});
need(mMaxSeen <= cm + 1e-4, `clay moisture tops out at ${mMaxSeen.toFixed(3)} (limit ${cm})`);
need(clayW > 0.5 * clayW0, `in 30 s the pool on clay went ${clayW0.toFixed(3)} -> ${clayW.toFixed(3)} deep`);
console.log(`     clay middle: moisture ${clayM.toFixed(2)}, water ${gc.water.toFixed(3)}, state ${gc.state}, grip ${gc.grip.toFixed(2)}`);
// let the clay pool drain away by hand and read the bare wet clay
for (const k of ck) s.w[k] = 0;
const gs = G.at(cx, cz, {});
need(gs.state === 'slick' && gs.grip < 0.35, `bare wet clay reads ${gs.state}, grip ${gs.grip.toFixed(2)}`);

// 4. route cost: wet soil costs a truck more, a tracked machine much less
const fleet = X.fleet;
const truck = moverOf(fleet.find((m) => m.kind === 'dumptruck') || fleet.find((m) => m.spec && m.spec.steer === 'wheel'));
const dozer = moverOf(fleet.find((m) => m.kind === 'bulldozer') || fleet.find((m) => m.spec && m.spec.steer === 'track'));
const rx = s.ox + 12, rz = s.oz - 12;
const rk = patch(rx, rz, 2, SOIL, 0.15);
const tDry = G.cost(rx, rz, truck), dDry = G.cost(rx, rz, dozer), stDry = G.at(rx, rz, {}).state;
for (const k of rk) s.m[k] = 1;
const tWet = G.cost(rx, rz, truck), dWet = G.cost(rx, rz, dozer), stWet = G.at(rx, rz, {}).state;
// (flat mud costs 1 over the speed kept there: about 1.56 for a truck, 1.2 for a dozer, ride.js Heft numbers)
need(tWet > tDry * 1.4 && (tWet - tDry) > 2 * (dWet - dDry), `soil ${stDry} -> ${stWet}: truck ${tDry.toFixed(2)} -> ${tWet.toFixed(2)}, tracked ${dDry.toFixed(2)} -> ${dWet.toFixed(2)}`);
// slick clay on a slope costs wheels more than slick clay on the flat
const fl = { on: true, obstacle: 0, slope: 0, water: 0, firm: 0.32, grip: 0.18, kind: CLAY, road: 0 };
const sl = { ...fl, slope: 0.3 };
const gg = { ...fl, grip: 0.9, firm: 0.6 }, gsl = { ...gg, slope: 0.3 };
need(G.cost(0, 0, truck, sl) - G.cost(0, 0, truck, fl) > G.cost(0, 0, truck, gsl) - G.cost(0, 0, truck, gg) + 1,
  `a slope costs a truck ${(G.cost(0, 0, truck, sl) - G.cost(0, 0, truck, fl)).toFixed(2)} extra on slick clay, ${(G.cost(0, 0, truck, gsl) - G.cost(0, 0, truck, gg)).toFixed(2)} on dry`);

console.log(fails.length ? `row71 NOT OK (${fails.length})` : 'row71 OK');
process.exit(fails.length ? 1 : 0);
