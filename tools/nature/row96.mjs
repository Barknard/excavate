// Row 96: cut the Nature Preserve's river off and the stretch below it dries up (Eddie: "if water stops flowing, the
// river dries up. that's called simple realism"). A tall dam right across the river (too high to spill) cuts it off;
// the water below runs on out of the window, soaks into its bed and dries in the air, and its volume falls toward
// none. Then the dam comes out and the river refills.
// node tools/world/harness.mjs tools/nature/row96.mjs [seed] [where along, 0..1] [seconds dammed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '11', frac = +(process.argv[3] || 0.5), T = +(process.argv[4] || 240), lift = 3;
const { X, frame, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: +seed });
X.daylight.start(); X.daylight.sessionLength = 1e6;
X.weather.set('clear', true); X.weather.left = 1e9;
const P = X.preserve, R = P.store.world.river, s = X.sand, W = P.win;
const qi = Math.round(R.pts.length * frac), [qx, qz] = R.pts[qi];
X.cam.follow = null; X.cam.view = 'close';
for (let f = 0; (!s.inside(qx, qz, 6) || W.busy) && f < 6000; f++) { X.cam.target.set(qx, 4, qz); frame(); }
run(20);
const bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
ok(s.inside(qx, qz, 6) && s.springs && s.springs.sink.length > 0, `the sim window holds the river at point ${qi} of ${R.pts.length}, with a way out`);
const tx = R.pts[qi + 1][0] - R.pts[qi - 1][0], tz = R.pts[qi + 1][1] - R.pts[qi - 1][1], tl = Math.hypot(tx, tz), ux = tx / tl, uz = tz / tl;
const along = (k) => { const [x, z] = s.toWorld(k % s.n, (k / s.n) | 0); return [(x - qx) * ux + (z - qz) * uz, -(x - qx) * uz + (z - qz) * ux]; };
// all the water below the dam's line in the window (the river and anything it floods), and how much of it stands deep
// enough to see as water (over 0.02)
const below = () => { let d = 0, wet = 0; for (let k = 0; k < s.n * s.n; k++) { const wk = s.w[k]; if (wk < 0.003) continue; if (along(k)[0] > 0.7) { d += wk; if (wk > 0.02) wet++; } } return { d, wet }; };
// first, left alone, the running river keeps its water (its bed drinks only once it is cut off)
const r0 = below(); run(30);
const v0 = below(), ox0 = s.ox, oz0 = s.oz;
ok(v0.d > r0.d * 0.93 && v0.wet > r0.wet * 0.93, `left alone the river keeps running full (${v0.d.toFixed(0)} of ${r0.d.toFixed(0)} after 30 s)`);
const top = R.ws[qi] + lift, dam = [], was = new Map();
let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1;
for (let k = 0; k < s.n * s.n; k++) {
  const [a] = along(k);
  if (Math.abs(a) > 0.8 || s.h[k] >= top) continue;
  was.set(k, [s.h[k], s.mat[k], s.rock ? s.rock[k] : 0, ...s.toWorld(k % s.n, (k / s.n) | 0)]);
  s.h[k] = top; s.w[k] = 0; s.mat[k] = 6; if (s.rock) s.rock[k] = top; dam.push(k);   // (rock: a wall the water can't cut, and that stands)
  const i = k % s.n, j = (k / s.n) | 0; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
}
s.markDirtyCells(i0, j0, i1, j1); s.wakeCells(i0 - 4, j0 - 4, i1 + 4, j1 + 4);
console.log(`a wall right across the window at (${qx.toFixed(1)}, ${qz.toFixed(1)}): ${dam.length} cells; water below ${v0.d.toFixed(0)} (${v0.wet} cells under water)`);
let t = 0, v = v0;
const at = {};
while (t < T) {
  run(10); t += 10; v = below();
  at[t] = v;
  if (t % 30 === 0) console.log(`t=${t} water below ${v.d.toFixed(1)} (${v.wet} cells under water)`);
}
const v60 = at[60] || v, v120 = at[120] || v;
ok(v60.d < v0.d * 0.5, `a minute after the river was cut off, half its water below had gone (${v60.d.toFixed(0)} of ${v0.d.toFixed(0)})`);
ok(v120.d < v0.d * 0.2, `two minutes after, most of it had gone (${v120.d.toFixed(0)} of ${v0.d.toFixed(0)})`);
ok(v.wet < v0.wet * 0.05, `after ${T} s the bed below is dry, but for a few puddles (${v.wet} of ${v0.wet} cells still under water)`);
// the wall comes out and the river comes back
// (by where each wall cell stands in the world: the sim window may have slid since, and the cells with it)
console.log(`window moved by (${(s.ox - ox0).toFixed(1)}, ${(s.oz - oz0).toFixed(1)}) while dammed`);
i0 = 1e9; i1 = -1; j0 = 1e9; j1 = -1;
for (const [, [h0, m0, r0, x, z]] of was) {
  const [ci, cj] = s.toCell(x, z), i = Math.round(ci), j = Math.round(cj), k = j * s.n + i;
  if (i < 0 || j < 0 || i >= s.n || j >= s.n) continue;
  s.h[k] = h0; s.mat[k] = m0; if (s.rock) s.rock[k] = r0;
  i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
}
s.markDirtyCells(i0, j0, i1, j1); s.wakeCells(i0 - 4, j0 - 4, i1 + 4, j1 + 4);
let back = 0;
for (let t2 = 0; t2 < 240; t2 += 10) { run(10); const b = below(); if (b.d > v0.d * 0.7) { back = t2 + 10; break; } }
ok(back > 0, back ? `the wall out, the river ran again below it in ${back} s` : 'the wall out, the river ran again below it');
console.log(bad.length ? `${bad.length} FAILED` : 'all row 96 checks passed');
process.exit(bad.length ? 1 : 0);
