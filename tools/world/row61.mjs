// Row 61: the rock breaker turns rocks into gravel; no stone vanishes. In the Nature Preserve a boulder is laid near the
// rock breaker, it is sent to break it (a tap order, as a child's tap), and it works on until nothing is left in reach.
// Then the stone still in rocks plus the gravel laid must hold (nearly) all of the boulder's stone, and the gravel
// must lie there as a heap you can see. node tools/world/harness.mjs tools/world/row61.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: +seed });
run(2);
// each rock model's stone at scale 1 (as fell.js ROCK_VOL), so the test also measures a game from before the fix
const D = 1.012, VOL = { boulder: D * (0.7 ** 3 * 0.68 * 0.9 + 0.38 ** 3 * 0.7), rock2: D * (0.42 ** 3 * 0.72 * 0.88 + 0.22 ** 3 * 0.75), rock: D * 0.36 ** 3 * 0.68 * 0.9, pebble: D * (0.2 ** 3 * 0.62 + 0.11 ** 3 * 0.62) };
const rockVolume = (t) => (VOL[t.model || t.k] || 0) * t.s ** 3;
const s = X.sand, F = X.preserve.fell, rb = X.fleet.find((m) => m.kind === 'rockbreaker');
X.weather.set('clear', true); X.weather.left = 1e9;
const p = rb.root.position;
// a clear spot a few units in front of it, inside the window, away from the other machines
let at = null;
for (let a = 0; a < 24 && !at; a++) for (const d of [5, 6, 7]) {
  const x = p.x + Math.sin(a * 0.26) * d, z = p.z + Math.cos(a * 0.26) * d;
  if (!s.inside(x, z, 4) || X.fleet.some((m) => m !== rb && Math.hypot(m.root.position.x - x, m.root.position.z - z) < 4)) continue;
  if (F.toys.some((t) => t.st === 'out' && Math.hypot(t.x - x, t.z - z) < 4)) continue;
  at = { x, z }; break;
}
const near = () => F.toys.filter((t) => t.st === 'out' && rockVolume(t) > 0 && Math.hypot(t.x - at.x, t.z - at.z) < 4);
const g0 = s.heightAt(at.x, at.z);
const b = F.addToy('boulder', 'boulder', at.x, at.z, g0, 0.4, 1.4);
const V0 = near().reduce((a, t) => a + rockVolume(t), 0);
const vol = () => (s.totalSand() + (s.sedOut || 0)) * s.dx * s.dx, sand0 = vol();
const h0 = Float32Array.from(s.h);
X.select(rb); rb.command({ x: at.x, z: at.z });
let t = 0;
for (; t < 150; t++) { run(1); if (b.st !== 'out' && near().length === 0 && (rb.state === 'ready' || rb.state === 'asleep' || rb.state === 'sleeping')) break; }
run(4);   // the heap settles
const left = near().reduce((a, q) => a + rockVolume(q), 0);
const laid = vol() - sand0;
// the gravel heap: cells within 2.5 units of the spot that rose and are gravel
let top = 0, gravel = 0;
const n = s.n;
for (let k = 0; k < n * n; k++) {
  const x = s.ox - s.size / 2 + ((k % n) + 0.5) * s.dx, z = s.oz - s.size / 2 + (((k / n) | 0) + 0.5) * s.dx;
  if (Math.hypot(x - at.x, z - at.z) > 2.5) continue;
  if (s.mat[k] === 2) gravel++;
  top = Math.max(top, s.h[k] - h0[k]);
}
const kept = (left + laid) / V0;
console.log(`boulder stone ${V0.toFixed(3)}; after ${t} s: in rocks ${left.toFixed(3)} (${near().length} left), gravel laid (ground grew) ${laid.toFixed(3)}; heap top ${top.toFixed(2)} gravel cells ${gravel}; breaks ${rb.breaks}`);
// (above 100%: the rock breaker's own gravel() in machines/rockbreaker.js still adds a little stone of its own at each crack)
const ok = b.st !== 'out' && kept > 0.85 && kept < 1.35 && top > 0.15 && gravel > 60;
console.log(`${ok ? 'OK' : 'NOT OK'} row61 rocks crack into gravel: ${(kept * 100).toFixed(0)}% of the stone kept (rocks plus gravel), heap ${top.toFixed(2)} high`);
process.exit(ok ? 0 : 1);
