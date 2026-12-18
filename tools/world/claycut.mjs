// Clay-cut, dry-sand relaxation, and user artesian spring test:
// 1. Undisturbed NC Red Clay and NC Grey Clay carved with cutBelow(..., { steep: true }) hold vertical walls
//    (> 60 deg max face slope) and preserve > 85% of carved depth after 3 s (no instant snap-fill).
// 2. Dry Sand cut with the same tool relaxes naturally to < 40 deg flank.
// 3. sand.addUserSpring() steadily emits water and grows waterTotal over 2 s.
// node tools/world/harness.mjs tools/world/claycut.mjs [seed]
import { boot } from './boot.mjs';

const { X, run } = await boot(`?skip=1&seed=${process.argv[2] || '7'}`, { fixedDice: 1234 });
const s = X.sand;
X.weather.set('clear', true);
X.weather.left = 1e9;
run(0.5);

const { GROUND, KIND } = await import('./src/materials.js');
const n = s.n, dx = s.dx;
const deg = (t) => Math.atan(t) * 180 / Math.PI;
const fails = [];

function setupPad(x, z, g, m, pack) {
  const [ci, cj] = s.toCell(x, z).map(Math.round);
  const pw = Math.round(4.5 / dx);
  const h0 = 3.8;
  for (let j = cj - pw; j <= cj + pw; j++) {
    for (let i = ci - pw; i <= ci + pw; i++) {
      const k = j * n + i;
      s.h[k] = h0;
      s.setGround(k, g, g);
      s.m[k] = m;
      s.w[k] = 0;
      s.pack[k] = pack;
      if (s.fresh) s.fresh[k] = 0;
    }
  }
  s.wakeCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  run(0.5);
  return { ci, cj, pw, h0 };
}

function measureCut(ci, cj, pw, h0) {
  let minH = Infinity, maxSlope = 0, fs = 0, fn = 0;
  for (let j = cj - pw + 1; j < cj + pw; j++) {
    for (let i = ci - pw + 1; i < ci + pw; i++) {
      const k = j * n + i;
      if (s.h[k] < minH) minH = s.h[k];
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sl = Math.abs(s.h[k] - s.h[k + a + b * n]) / dx;
        if (sl > maxSlope) maxSlope = sl;
      }
    }
  }
  const depth = h0 - minH;
  if (depth > 0.05) {
    for (let j = cj - pw + 1; j < cj + pw; j++) {
      for (let i = ci - pw + 1; i < ci + pw; i++) {
        const k = j * n + i, d = h0 - s.h[k];
        if (d < 0.15 * depth || d > 0.85 * depth) continue;
        const gx = (s.h[k + 1] - s.h[k - 1]) / (2 * dx), gz = (s.h[k + n] - s.h[k - n]) / (2 * dx);
        fs += Math.hypot(gx, gz);
        fn++;
      }
    }
  }
  return { depth, maxDeg: deg(maxSlope), flankDeg: fn ? deg(fs / fn) : 0 };
}

// 1. Undisturbed Red Clay & Grey Clay vertical trenches
const clayCases = [
  ['red clay', KIND.clay, GROUND[KIND.clay].mPeak * GROUND[KIND.clay].mMax, 160],
  ['grey clay', KIND.greyclay, GROUND[KIND.greyclay].mPeak * GROUND[KIND.greyclay].mMax, 160],
];

let slot = 0;
for (const [name, g, m, pack] of clayCases) {
  const x = s.ox - 16 + slot * 11, z = s.oz - 14;
  slot++;
  const { ci, cj, pw, h0 } = setupPad(x, z, g, m, pack);
  // Carve a short trench across 3 points along x
  for (const ox of [-0.6, 0, 0.6]) {
    s.cutBelow(x + ox, z, 0.85, h0 - 0.9, 120, null, { steep: true });
  }
  const init = measureCut(ci, cj, pw, h0);
  run(3);
  const after = measureCut(ci, cj, pw, h0);
  const kept = init.depth > 0.1 ? after.depth / init.depth : 0;
  const ok = init.depth > 0.5 && after.maxDeg > 60 && kept > 0.85;
  if (!ok) fails.push(name);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} depth ${init.depth.toFixed(2)} -> ${after.depth.toFixed(2)} m (kept ${(kept * 100).toFixed(1)}%), steepest wall ${after.maxDeg.toFixed(1)} deg`);
}

// 2. Dry Sand natural relaxation
{
  const x = s.ox + 8, z = s.oz - 14;
  const { ci, cj, pw, h0 } = setupPad(x, z, KIND.sand, 0.02, 128);
  for (const ox of [-0.6, 0, 0.6]) {
    s.cutBelow(x + ox, z, 0.85, h0 - 0.9, 120, null, { steep: true });
  }
  run(5);
  const after = measureCut(ci, cj, pw, h0);
  const ok = after.flankDeg > 15 && after.flankDeg < 40;
  if (!ok) fails.push('dry sand');
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${'dry sand'.padEnd(10)} depth ${after.depth.toFixed(2)} m, relaxed flank ${after.flankDeg.toFixed(1)} deg (steepest step ${after.maxDeg.toFixed(1)} deg, < 40 deg)`);
}

// 3. Well Driller & User Artesian Spring steady emission
{
  const driller = X.fleet.find((m) => m.kind === 'driller');
  const sx = s.ox - 6, sz = s.oz + 10;
  setupPad(sx, sz, KIND.clay, GROUND[KIND.clay].mPeak * GROUND[KIND.clay].mMax, 160);
  const wBefore = s.waterTotal;
  let cbCount = 0;
  const prevCb = s.onUserSpring;
  s.onUserSpring = (x, z) => { cbCount++; if (prevCb) prevCb(x, z); };
  s.addUserSpring(sx, sz, 28);
  const wAfterSeed = s.waterTotal;
  run(2);
  const wAfterRun = s.waterTotal;
  const okDriller = Boolean(driller && typeof driller.drillSteps === 'function');
  const okSpring = cbCount === 1 && wAfterSeed > wBefore && wAfterRun > wAfterSeed + 1.0 && s.userSprings.length >= 1;
  const ok = okDriller && okSpring;
  if (!ok) fails.push('user spring');
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${'spring'.padEnd(10)} driller=${okDriller}, cb=${cbCount}, waterTotal ${wBefore.toFixed(2)} -> ${wAfterSeed.toFixed(2)} -> ${wAfterRun.toFixed(2)}`);
}

console.log(fails.length ? `claycut NOT OK (${fails.join(', ')})` : 'claycut OK');
process.exit(fails.length ? 1 : 0);
