// The hybrid grains (?grains=hybrid, method 4 of grain-methods-research.md), held behind the flag until Eddie picks.
// Pours a stream of real sand onto flat ground and checks: the grains heap (they lie on each other, not inside each
// other), they melt into the ground, no sand is lost or made, and the contacts stay inside their time. Without the
// flag the grains must not lie about at all (the default is unchanged).
// node tools/world/harness.mjs tools/world/grainshyb.mjs [hybrid|default]
import { boot } from './boot.mjs';
const mode = process.argv[2] || 'hybrid';
const { X, run } = await boot(`?skip=1${mode === 'hybrid' ? '&grains=hybrid' : ''}`, { fixedDice: 4242 });
const s = X.sand, G = X.particles.grains;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
const mass = () => s.totalSand() + G.inFlight() + X.fleet.reduce((a, m) => a + (m.load || 0), 0);
const m0 = mass(), x = -6, z = 5, h0 = s.heightAt(x, z);
// the contacts' time, measured here (the harness's clock stands still)
let colN = 0, colSum = 0, colMax = 0;
const colAll = [];
const c0 = G.contact.bind(G);
G.contact = () => { const t = process.hrtime.bigint(); c0(); const ms = Number(process.hrtime.bigint() - t) / 1e6; colN++; if (colN > 30) { colSum += ms; colMax = Math.max(colMax, ms); colAll.push(ms); } };
let most = 0, worstOver = 0, overSum = 0, overN = 0, pairs = 0;
for (let f = 0; f < 240; f++) {
  // a steady pour from a unit and a half up (as a loader's bucket tips): sand taken from far away, so the ledger holds
  if (f < 150) {
    const v = 0.9;
    s.cutBelow(14, -14, 1.2, -100, v, {});
    G.stream(x, h0 + 1.5, z, 0.3, -0.5, 0.1, v, 0.15, 3, 0.25, 0);
  }
  const t0 = performance.now();
  run(1 / 60);
    most = Math.max(most, G.pileN);
  // overlap between lying grains (as a share of the two radii)
  if (f % 20 === 19) {
    for (let i = 0; i <= G.hi; i++) {
      if (G.st[i] !== 4 || G.age[i] < 0.1) continue;
      for (let j = i + 1; j <= G.hi; j++) {
        if (G.st[j] !== 4 || G.age[j] < 0.1) continue;
        const dx = G.p[j * 3] - G.p[i * 3], dy = G.p[j * 3 + 1] - G.p[i * 3 + 1], dz = G.p[j * 3 + 2] - G.p[i * 3 + 2];
        const rs = (G.r[i] + G.r[j]) * 0.75, d = Math.hypot(dx, dz, dy);
        if (d < rs) { overSum += (rs - d) / rs; overN++; }
        if (d < rs * 1.3) pairs++;
        if (d < rs && (rs - d) / rs > worstOver) { worstOver = (rs - d) / rs; if (process.env.DBG) console.log('pair', i, j, 'over', worstOver.toFixed(2), 'still', G.still[i].toFixed(2), G.still[j].toFixed(2), 'age', G.age[i].toFixed(2), G.age[j].toFixed(2), 'above ground', (G.p[i*3+1] - s.drawnAt(G.p[i*3], G.p[i*3+2])).toFixed(3), (G.p[j*3+1] - s.drawnAt(G.p[j*3], G.p[j*3+2])).toFixed(3), 'r', G.r[i].toFixed(3), G.r[j].toFixed(3), 'dxz', Math.hypot(dx, dz).toFixed(3), 'dy', dy.toFixed(3)); }
      }
    }
  }
}
run(4);
colAll.sort((a, b) => a - b);
const p95 = colAll[Math.floor(colAll.length * 0.95)] || 0;
const m1 = mass(), heap = s.heightAt(x, z) - h0;
let spread = 0, wsum = 0;
for (let a = -3; a <= 3; a += 0.125) for (let b = -3; b <= 3; b += 0.125) { const d = s.heightAt(x + a, z + b) - h0; if (d > 0.01) { spread += d * Math.hypot(a, b); wsum += d; } }
console.log('mean distance of the poured sand from the spout', (spread / Math.max(1e-9, wsum)).toFixed(2));
console.log(`${mode}: most grains lying at once ${most}, heap ${heap.toFixed(2)} high, worst overlap ${(worstOver * 100).toFixed(0)}% of the radii (mean ${(100 * overSum / Math.max(1, overN)).toFixed(0)}% over ${overN} of ${pairs} near pairs), contacts mean ${(colSum / Math.max(1, colN - 30)).toFixed(3)} ms (95th percentile ${p95.toFixed(3)}, max ${colMax.toFixed(3)}, ${colN} runs), sand ${m0.toFixed(2)} -> ${m1.toFixed(2)}`);
ok(Math.abs(m1 - m0) < Math.max(0.5, m0 * 1e-5), 'no sand lost or made');
ok(heap > 0.2, 'the poured sand heaps up');
ok(G.pileN === 0 && G.alive < 40, 'every grain has melted into the ground after a few seconds');
if (mode === 'hybrid') {
  ok(most > 20, 'grains lie on the ground as grains before they melt');
  ok(most <= 470, 'no more than the cap lie about');
  ok(overSum / Math.max(1, overN) < 0.2, 'lying grains do not sink into each other (mean overlap under 20%)');
  ok(p95 < 0.8, 'the contacts take under 0.8 ms in 95% of frames (desktop)');
} else ok(most === 0, 'without the flag no grain lies about (the default unchanged)');
console.log(bad.length ? 'NOT OK grainshyb ' + bad.join('; ') : `OK grainshyb (${mode})`);
process.exit(bad.length ? 1 : 0);
