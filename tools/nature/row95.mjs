// Row 95 (Eddie: "if water is poured on snow, it makes ice"): in a winter Nature Preserve, water poured on snow
// freezes into a sheet of ice that stays, feels slick to a machine (sim.groundFeel), draws (waterfx.js ice sheet), and
// goes where the ground under it is dug away. Summer water on the same ground never freezes.
// node tools/world/harness.mjs tools/nature/row95.mjs [seed] [season]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', sea = process.argv[3] || 'winter';
const { X, frame, run } = await boot(`?preserve=1&skip=1&season=${sea}&seed=${seed}`, { fixedDice: +seed });
X.daylight.start(); X.daylight.sessionLength = 1e6;
X.weather.set('clear', true); X.weather.left = 1e9;
const s = X.sand, W = X.preserve.win, fx = X.particles.waterfx;
for (let f = 0; W.busy && f < 6000; f++) frame();
run(5);
const bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
// a flat, dry patch of snow (well inside the window, away from the river, the lake and the camera's edge)
const n = s.n, R = 4, snowy = (q) => sea !== 'winter' || s.mat[q] === 4;   // (in summer: any ground, made snow below)
let best = -1, bestD = 1e9;
const [cx, cz] = s.toCell(X.cam.target.x, X.cam.target.z);
for (let j = R + 8; j < n - R - 8; j += 2) for (let i = R + 8; i < n - R - 8; i += 2) {
  const k = j * n + i;
  if (!snowy(k) || s.mat[k] >= 6 || s.w[k] > 0.001 || s.shore[k] >= 200) continue;
  let flat = true;
  for (let b = -R; b <= R && flat; b++) for (let a = -R; a <= R; a++) {
    const q = (j + b) * n + i + a;
    if (!snowy(q) || s.mat[q] >= 6 || s.w[q] > 0.001 || s.shore[q] >= 200 || Math.abs(s.h[q] - s.h[k]) > 0.08) { flat = false; break; }
  }
  if (!flat) continue;
  const d = Math.hypot(i - cx, j - cz);
  if (d < bestD) { bestD = d; best = k; }
}
if (best < 0) { ok(false, `${sea}: a flat patch of snow in the window`); process.exit(1); }
const [x, z] = s.toWorld(best % n, (best / n) | 0);
ok(true, `${sea}: a flat patch of snow at (${x.toFixed(1)}, ${z.toFixed(1)})`);
if (sea !== 'winter') for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) s.mat[best + b * n + a] = 4;
const near = (fn) => { let c = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (fn(best + b * n + a)) c++; return c; };
const iced = () => s.ice === null ? 0 : near((q) => s.iced(q));
const wet = () => near((q) => s.w[q] > 0.003);
const feel0 = { ...s.groundFeel(x, z) };
// a bucket of water on it (about 12 cm deep over a 1 m circle)
s.addWater(x, z, 1, 0.12 * Math.PI / (s.dx * s.dx));   // (addWater spreads vol as depth over the cells)
run(1);
console.log(`poured: ${wet()} cells under water`);
let t = 1, first = 0;
while (t < 60) { run(5); t += 5; if (!first && iced() > 0) first = t; }
const n60 = iced(), w60 = wet();
console.log(`after ${t} s: ${n60} cells iced, ${w60} still under water, frozen ${s.frozen.toFixed(3)}`);
if (sea !== 'winter') {
  ok(n60 === 0 && s.frozen === 0, `${sea}: the water never froze`);
} else {
  ok(first > 0 && first <= 20, `the water froze over within ${first || '>60'} s`);
  ok(n60 >= 9, `a sheet of ice ${n60} cells wide where it was poured`);
  ok(w60 <= n60 / 4, `the puddle is ice now, not water (${w60} cells still under water)`);
  const f = s.groundFeel(x, z);
  ok(f.state === 'icy' && f.grip < feel0.grip - 0.1, `the ice is slick to a machine (grip ${f.grip.toFixed(2)}, the snow was ${feel0.grip.toFixed(2)})`);
  ok(s.iceAt(x, z), 'sand.iceAt says ice there');
  run(1);
  ok(fx.iceMesh.visible && fx.iceN >= n60, `the ice sheet draws (${fx.iceN} cells)`);
  run(60);
  ok(iced() >= n60, `a minute on the ice is still there (${iced()} cells)`);
  // dig the middle of it away: the ice there goes with the ground
  const h0 = s.h[best];
  const took = s.cutBelow(x, z, 0.5, h0 - 0.2, 10, null);
  run(2);
  ok(took > 0 && !s.iceAt(x, z), `dug ${took.toFixed(2)} out of the middle: no ice in the hole`);
  ok(iced() > 0 && iced() < n60, `the ice round the hole stays (${iced()} cells)`);
}
console.log(bad.length ? `${bad.length} FAILED` : 'all row 95 checks passed');
process.exit(bad.length ? 1 : 0);
