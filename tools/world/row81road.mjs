// Row 81 (world): road courses. layCourse settles a lumpy pour on a strip into one even course of a kind (level
// across, smooth along, no sand made or lost, the top that kind) and roll packs it and irons out bumps, also keeping
// the sand. node tools/world/harness.mjs tools/world/row81road.mjs [seed]
import { boot } from './boot.mjs';
const { X, run } = await boot(`?skip=1&seed=${process.argv[2] || '7'}`);
const s = X.sand, n = s.n;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { KIND } = await import('./src/materials.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const vol = () => { let v = 0; for (let k = 0; k < n * n; k++) v += s.h[k]; return v; };
// a road 8 m long, 3.6 m wide, along x at z = 10, with lumpy gravel poured on it
const pts = [{ x: -4, z: 10.5 }, { x: 0, z: 10.5 }, { x: 4, z: 10.5 }];
for (let q = 0; q < 14; q++) s.addMound(-3.5 + q * 0.55, 10 + (q % 3 - 1) * 0.6, 0.5, 0.05 / (s.dx * s.dx), 0.1, KIND.gravel, true);
run(0.2);
const v0 = vol();
const laid = s.layCourse({ pts, w: 3.6 }, KIND.gravel, 0.15);
const v1 = vol();
// across the road: level; along it: it follows the ground's grade but smoothly (no kink over 1 cm between cells)
const cell = (x, z) => { const [i, j] = s.toCell(x, z); return Math.round(j) * n + Math.round(i); };
let across = 0; for (let t = -1.5; t <= 1.5; t += 0.25) across = Math.max(across, Math.abs(s.h[cell(0, 10.5 + t)] - s.h[cell(0, 10.5)]));
let step = 0; for (let x = -3.5; x < 3.5; x += 0.125) step = Math.max(step, Math.abs(s.h[cell(x + 0.125, 10.2)] - 2 * s.h[cell(x, 10.2)] + s.h[cell(x - 0.125, 10.2)]));
need(laid > 300 && Math.abs(v1 - v0) < 1e-6 * Math.abs(v0) + 1e-3, `layCourse laid ${laid} cells and kept the sand (${(v1 - v0).toExponential(2)})`);
need(across < 0.02 && step < 0.01, `the course is level across (${(across * 100).toFixed(1)} cm) and smooth along (worst kink ${(step * 100).toFixed(1)} cm)`);
const k = cell(0, 10.5);
need(s.mat[k] === KIND.gravel && s.top[k] >= 0.15 - 1e-6 && s.pack[k] >= 150, `the top is gravel, ${s.top[k].toFixed(2)} m, spread (pack ${s.pack[k]})`);
// an asphalt course on top, narrower, rolled
s.layCourse({ pts, w: 2.8 }, KIND.asphalt, 0.08);
s.h[k] += 0.03; const v2 = vol();
for (let pass = 0; pass < 6; pass++) for (let x = -3.5; x <= 3.5; x += 0.25) s.roll(x, 10.5, 0.6);
const v3 = vol();
need(Math.abs(v3 - v2) < 1e-3 && s.pack[k] > 240 && s.mat[k] === KIND.asphalt && s.m[k] === 0, `rolled: pack ${s.pack[k]}, asphalt, dry, sand kept (${(v3 - v2).toExponential(2)})`);
const bump = s.h[k] - (s.h[cell(-0.5, 10.5)] + s.h[cell(0.5, 10.5)]) / 2;
need(bump < 0.01, `a 3 cm bump rolls out to ${(bump * 100).toFixed(1)} cm`);
run(5);
const after = Math.abs(s.h[cell(0, 10.5)] - s.h[cell(0, 10.0)]);
need(after < 0.03, `the course stays put after 5 s (${(after * 100).toFixed(1)} cm across)`);
console.log(fails.length ? `row81road NOT OK (${fails.length})` : 'row81road OK');
process.exit(fails.length ? 1 : 0);
