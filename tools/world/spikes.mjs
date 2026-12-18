// Spike test: build a heap the way the excavator does (many bucketfuls dropped on the same spot with addMound) and
// measure how steep and spiky it really is once it has settled. Real loose piles stand at their angle of repose
// (about 30-40 degrees, never much past 45), with no needle or tower on top.
// node tools/world/harness.mjs tools/world/spikes.mjs [seed]
import { boot } from './boot.mjs';
const { X, frame, run } = await boot(`?skip=1&seed=${process.argv[2] || '7'}`, { fixedDice: 1234 });
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9; run(0.5);
const { GROUND, KIND } = await import('./src/materials.js');
const n = s.n, dx = s.dx, deg = (t) => Math.atan(t) * 180 / Math.PI;
const truck = X.fleet.find((m) => m.kind === 'dumptruck');
const LOAD = truck.capacity;
const cases = [['clay damp', KIND.clay, GROUND[KIND.clay].mPeak * GROUND[KIND.clay].mMax], ['soil damp', KIND.soil, GROUND[KIND.soil].mPeak], ['sand damp', KIND.sand, GROUND[KIND.sand].mPeak], ['sand dry', KIND.sand, 0.02], ['gravel', KIND.gravel, 0.02]];
const fails = [];
let slot = 0;
for (const [name, g, m] of cases) {
  const x = s.ox - 20 + slot * 9, z = s.oz - 18; slot++;
  const [ci, cj] = s.toCell(x, z).map(Math.round), pw = Math.round(4.5 / dx), h0 = s.heightAt(x, z);
  for (let j = cj - pw; j <= cj + pw; j++) for (let i = ci - pw; i <= ci + pw; i++) { const k = j * n + i; s.h[k] = h0; s.setGround(k, KIND.sand, KIND.sand); s.m[k] = 0.02; s.w[k] = 0; s.pack[k] = 128; if (s.fresh) s.fresh[k] = 0; }
  s.wakeCells(ci - pw - 2, cj - pw - 2, ci + pw + 2, cj + pw + 2);
  for (let b = 0; b < 8; b++) { s.addMound(x, z, 0.75, LOAD / 5, m, g); run(1); }
  run(15);
  let peak = 0, maxSlope = 0, spike = 0, steep = 0, cnt = 0;
  for (let j = cj - pw + 1; j < cj + pw; j++) for (let i = ci - pw + 1; i < ci + pw; i++) {
    const k = j * n + i, d = s.h[k] - h0; if (d < 0.03) continue;
    cnt++; if (d > peak) peak = d;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const sl = Math.abs(s.h[k] - s.h[k + a + b * n]) / dx; if (sl > maxSlope) maxSlope = sl; if (sl > 1.2) steep++; }
    const mean = (s.h[k - 1] + s.h[k + 1] + s.h[k - n] + s.h[k + n]) / 4; if (s.h[k] - mean > spike) spike = s.h[k] - mean;
  }
  const ok = deg(maxSlope) < 65 && spike < dx * 1.0;   // (a perfect 45 degree cone has a tip dx above its neighbours; anything taller is a needle)
  if (!ok) fails.push(name);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} peak ${peak.toFixed(2)} m, steepest step ${deg(maxSlope).toFixed(0)} deg, steep cell pairs ${steep}, tallest needle ${(spike * 1000).toFixed(0)} mm, cells ${cnt}`);
}
console.log(fails.length ? `spikes NOT OK (${fails.join(', ')})` : 'spikes OK');
process.exit(fails.length ? 1 : 0);
