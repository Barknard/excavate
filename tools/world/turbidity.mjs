// Turbidity, sediment advection, mass conservation, and cliff waterfall detection test:
// 1. Underwater Red Clay (KIND.clay = 3) and Sand (KIND.sand = 0) dumping via addMound conserves
//    totalSand() within < 0.01% both immediately after dumping and after stepWater advection.
// 2. Suspended sediment (sand.sed > 0) with matching sand.sedMat (KIND.clay / KIND.sand) is
//    generated underwater and advects downstream during stepWater.
// 3. Water pouring over a steep clay cliff records sand.fallN > 0 with valid cliff drop dh > 0.22.
// node tools/world/harness.mjs tools/world/turbidity.mjs [seed]
import { boot } from './boot.mjs';

const seed = +(process.argv[2] || 7);
const { X, frame, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: 1234 });
const { KIND } = await import('./src/materials.js');
const S = X.sand;
const n = S.n, dx = S.dx;

X.weather.set('clear', true);
X.weather.left = 1e9;
run(0.5);

let bad = 0;
const assert = (cond, msg) => {
  if (cond) console.log(`ok   ${msg}`);
  else { console.log(`BAD  ${msg}`); bad++; }
};

// Build a watertight, non-eroding rock-lined channel centered at zCenter, sloping from x0 down to x1.
function buildSlopedChannel(x0, x1, zCenter, halfW, hStart, hEnd) {
  const [i0, j0] = S.toCell(x0, zCenter - halfW - 1.2).map(Math.round);
  const [i1, j1] = S.toCell(x1, zCenter + halfW + 1.2).map(Math.round);
  const wallH = Math.max(hStart, hEnd) + 1.5;
  for (let j = j0; j <= j1; j++) {
    const z = S.oz + (j + 0.5) * dx - S.size * 0.5;
    const dz = Math.abs(z - zCenter);
    for (let i = i0; i <= i1; i++) {
      const x = S.ox + (i + 0.5) * dx - S.size * 0.5;
      const k = j * n + i;
      const t = Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
      const inWall = dz > halfW || x < x0 + 0.6 || x > x1 - 0.6;
      S.h[k] = inWall ? wallH : hStart + (hEnd - hStart) * t;
      S.setGround(k, KIND.rock, KIND.rock);
      S.m[k] = 0.25;
      S.w[k] = 0;
      S.sed[k] = 0;
      S.sedMat[k] = 0;
      S.pack[k] = 245;
      if (S.fresh) S.fresh[k] = 0;
    }
  }
  // Fill upper basin [x0 + 0.8 .. x0 + 5.0] with water so a brisk stream flows toward +x
  const [wi0, wj0] = S.toCell(x0 + 0.8, zCenter - halfW + 0.15).map(Math.round);
  const [wi1, wj1] = S.toCell(x0 + 5.0, zCenter + halfW - 0.15).map(Math.round);
  for (let j = wj0; j <= wj1; j++) {
    for (let i = wi0; i <= wi1; i++) {
      S.setWaterCell(j * n + i, 0.40);
    }
  }
  S.wakeCells(i0 - 1, j0 - 1, i1 + 1, j1 + 1);
  S.waterOn = true;
  run(0.35);
  return { i0, j0, i1, j1 };
}

function measureSedInBox(xMin, xMax, zMin, zMax, expectedMat) {
  const [i0, j0] = S.toCell(xMin, zMin).map(Math.round);
  const [i1, j1] = S.toCell(xMax, zMax).map(Math.round);
  let sumAll = 0, sumMat = 0, maxMat = 0, countMat = 0;
  for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) {
    for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
      const k = j * n + i;
      const sk = S.sed[k];
      if (sk > 0) {
        sumAll += sk;
        if (S.sedMat[k] === expectedMat) {
          sumMat += sk;
          if (sk > maxMat) maxMat = sk;
          if (sk > 1e-5) countMat++;
        }
      }
    }
  }
  return { sumAll, sumMat, maxMat, countMat };
}

// 1) Red Clay underwater dump + mass conservation + downstream turbidity advection (Channel A at z = -6)
buildSlopedChannel(-4, 14, -6, 1.3, 4.8, 2.2);
const dumpX = 0.0, dumpZClay = -6;
const [cdi, cdj] = S.toCell(dumpX, dumpZClay).map(Math.round);
const wAtClayDump = S.w[cdj * n + cdi];
assert(wAtClayDump > 0.05, `water flowing at clay dump site (w=${wAtClayDump.toFixed(4)})`);

const sandBeforeClay = S.totalSand();
const sedOutBeforeClay = S.sedOut;
const clayVol = 0.65;
S.addMound(dumpX, dumpZClay, 0.55, clayVol, 0.35, KIND.clay, true);

const sandAfterClayDump = S.totalSand();
const clayDumpErrPct = Math.abs(sandAfterClayDump - (sandBeforeClay + clayVol)) / (sandBeforeClay + clayVol) * 100;
assert(clayDumpErrPct < 0.01, `clay underwater dump mass conserved (delta=${clayDumpErrPct.toFixed(6)}% < 0.01%)`);

const clayLocal = measureSedInBox(dumpX - 1.0, dumpX + 1.0, dumpZClay - 1.2, dumpZClay + 1.2, KIND.clay);
assert(clayLocal.sumMat > 0 && clayLocal.countMat > 0,
  `clay dump generated suspended sediment sed>0 with sedMat=KIND.clay(${KIND.clay}) (sum=${clayLocal.sumMat.toFixed(5)}, cells=${clayLocal.countMat})`);

run(1.5);
const sandAfterClayFlow = S.totalSand();
const clayFlowErrPct = Math.abs(sandAfterClayFlow + (S.sedOut - sedOutBeforeClay) - (sandBeforeClay + clayVol)) / (sandBeforeClay + clayVol) * 100;
assert(clayFlowErrPct < 0.01, `clay stream flow mass conserved (delta=${clayFlowErrPct.toFixed(6)}% < 0.01%, sedOut=${(S.sedOut - sedOutBeforeClay).toFixed(6)})`);

const clayDownstream = measureSedInBox(dumpX + 0.8, 12.5, dumpZClay - 1.2, dumpZClay + 1.2, KIND.clay);
assert(clayDownstream.sumMat > 0 && clayDownstream.countMat > 0,
  `clay turbidity advected downstream during stepWater (sum=${clayDownstream.sumMat.toFixed(5)}, max=${clayDownstream.maxMat.toFixed(5)}, cells=${clayDownstream.countMat})`);

// 2) Sand underwater dump + mass conservation + downstream turbidity advection (Channel B at z = +6)
buildSlopedChannel(-4, 14, 6, 1.3, 5.4, 2.0);
const dumpZSand = 6;
const [sdi, sdj] = S.toCell(dumpX, dumpZSand).map(Math.round);
const wAtSandDump = S.w[sdj * n + sdi];
assert(wAtSandDump > 0.05, `water flowing at sand dump site (w=${wAtSandDump.toFixed(4)})`);

const sandBeforeSand = S.totalSand();
const sedOutBeforeSand = S.sedOut;
const sandVol = 0.65;
S.addMound(dumpX, dumpZSand, 0.55, sandVol, 0.15, KIND.sand, true);

const sandAfterSandDump = S.totalSand();
const sandDumpErrPct = Math.abs(sandAfterSandDump - (sandBeforeSand + sandVol)) / (sandBeforeSand + sandVol) * 100;
assert(sandDumpErrPct < 0.01, `sand underwater dump mass conserved (delta=${sandDumpErrPct.toFixed(6)}% < 0.01%)`);

const sandLocal = measureSedInBox(dumpX - 1.0, dumpX + 1.0, dumpZSand - 1.2, dumpZSand + 1.2, KIND.sand);
assert(sandLocal.sumMat > 0 && sandLocal.countMat > 0,
  `sand dump generated suspended sediment sed>0 with sedMat=KIND.sand(${KIND.sand}) (sum=${sandLocal.sumMat.toFixed(5)}, cells=${sandLocal.countMat})`);

let sandPeakSum = 0, sandPeakMax = 0, sandPeakCells = 0;
for (let step = 0; step < 12; step++) {
  run(0.125);
  const ds = measureSedInBox(dumpX + 0.8, 12.5, dumpZSand - 1.2, dumpZSand + 1.2, KIND.sand);
  if (ds.sumMat > sandPeakSum) { sandPeakSum = ds.sumMat; sandPeakMax = ds.maxMat; sandPeakCells = ds.countMat; }
}
const sandAfterSandFlow = S.totalSand();
const sandFlowErrPct = Math.abs(sandAfterSandFlow + (S.sedOut - sedOutBeforeSand) - (sandBeforeSand + sandVol)) / (sandBeforeSand + sandVol) * 100;
assert(sandFlowErrPct < 0.01, `sand stream flow mass conserved (delta=${sandFlowErrPct.toFixed(6)}% < 0.01%, sedOut=${(S.sedOut - sedOutBeforeSand).toFixed(6)})`);

assert(sandPeakSum > 0 && sandPeakCells > 0,
  `sand turbidity advected downstream during stepWater (peakSum=${sandPeakSum.toFixed(5)}, peakMax=${sandPeakMax.toFixed(5)}, cells=${sandPeakCells})`);

// 3) Steep clay cliff waterfall: check sand.fallN > 0 when water pours over a steep clay cliff
{
  const [ci0, cj0] = S.toCell(2, -1.5).map(Math.round);
  const [ci1, cj1] = S.toCell(10, 1.5).map(Math.round);
  const [cMid] = S.toCell(6, 0).map(Math.round);
  for (let j = cj0; j <= cj1; j++) {
    const z = S.oz + (j + 0.5) * dx - S.size * 0.5;
    const edgeZ = Math.abs(z) > 1.0;
    for (let i = ci0; i <= ci1; i++) {
      const k = j * n + i;
      const edgeX = i === ci0 || i === ci1;
      S.h[k] = (edgeZ || edgeX) ? 6.4 : (i <= cMid ? 5.2 : 2.6);
      S.setGround(k, KIND.clay, KIND.clay);
      S.m[k] = 0.28;
      S.w[k] = 0;
      S.sed[k] = 0;
      S.pack[k] = 240;
      if (S.fresh) S.fresh[k] = 0;
    }
  }
  S.wakeCells(ci0 - 1, cj0 - 1, ci1 + 1, cj1 + 1);
  run(0.2);
  S.addWater(4.6, 0, 1.1, 14);
  let maxFallN = 0, maxDh = 0;
  for (let f = 0; f < 180; f++) {
    frame();
    if (S.fallN > maxFallN) {
      maxFallN = S.fallN;
      for (let q = 0; q < S.fallN; q++) {
        const dh = S.falls[q * 7 + 5];
        if (dh > maxDh) maxDh = dh;
      }
    }
  }
  assert(maxFallN > 0 && maxDh > 0.22, `steep clay cliff waterfall detected (maxFallN=${maxFallN}, maxDh=${maxDh.toFixed(3)})`);
}

console.log(bad ? `FAIL ${bad}` : 'OK');
process.exit(bad ? 1 : 0);
