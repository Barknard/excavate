// Row 59: does the water jump when the camera is dragged (the preserve's window slides)? Puts the window on the
// river, lets it settle, then drags the view (input's panBy hook, as a right-click drag) so the window slides, and
// compares the water in the cells that stayed in the window (world coordinates): depth, flow, and how busy it is
// in the seconds after, against the same seconds with no drag. node tools/world/harness.mjs tools/world/row59.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, frame, run } = await boot(`?preserve=1&skip=1&seed=${seed}`);
const P = X.preserve, R = P.store.world.river, s = X.sand, W = P.win;
X.weather.set('clear', true); X.weather.left = 1e9;
const mid = R.pts[Math.floor(R.pts.length * 0.45)];
X.cam.follow = null; X.cam.view = 'close'; X.cam.target.set(mid[0], 3, mid[1]);
let f = 0;
while ((Math.abs(W.midX - mid[0]) > 18 || Math.abs(W.midZ - mid[1]) > 18 || W.busy) && f < 3000) { frame(); f++; X.cam.target.set(mid[0], 3, mid[1]); }
run(20);
const n = s.n, dx = s.dx;
// world cell index of window cell k
const gk = (k) => { const gi = Math.round((s.ox - s.size / 2) / dx) + (k % n), gj = Math.round((s.oz - s.size / 2) / dx) + ((k / n) | 0); return gi * 100000 + gj; };
const snap = () => { const m = new Map(); for (let k = 0; k < n * n; k++) if (s.w[k] > 0.003) m.set(gk(k), [s.w[k], s.vx[k], s.vz[k], s.h[k]]); return m; };
let lastV = 0;
const cmp = (a, b, label) => {
  let both = 0, dw = 0, dv = 0, gone = 0, sumw = 0;
  const kx = new Set(); for (let k = 0; k < n * n; k++) kx.add(gk(k));
  for (const [key, va] of a) { if (!kx.has(key)) continue; const vb = b.get(key); sumw += va[0]; if (!vb) { gone++; dw += va[0]; continue; } both++; dw += Math.abs(va[0] - vb[0]); dv += Math.hypot(va[1] - vb[1], va[2] - vb[2]); }
  console.log(`${label}: overlap wet ${both}, gone ${gone}, |dw| sum ${dw.toFixed(2)} of ${sumw.toFixed(1)} (${(100 * dw / Math.max(1e-9, sumw)).toFixed(1)}%), mean |dv| ${(dv / Math.max(1, both)).toFixed(4)}`);
  lastV = dv / Math.max(1, both);
  return dw / Math.max(1e-9, sumw);
};
// what the water mesh shows: flow and depth attributes of the window terrain's water
// baseline: one second with no drag
let a = snap(); run(125 / 60); const base = cmp(a, snap(), 'no drag, 125 frames'); const baseV = lastV;
// drag: right-click drag across ~26 units (the window slides one chunk)
const pan = X.input.hooks.panBy;
a = snap();
const slides0 = W.stats.slides;
let fr = 0;
while (W.stats.slides === slides0 && fr < 600) { pan(-12, 0); frame(); fr++; }
const b = snap();
const jump = cmp(a, b, `drag (${fr} frames, slid ${W.stats.slides - slides0})`); const jumpV = lastV;
run(1); const after = cmp(b, snap(), 'one second after the slide');
// a second slide the other way along z (dragging down)
a = snap(); const s1 = W.stats.slides; fr = 0;
while (W.stats.slides === s1 && fr < 600) { pan(0, 12); frame(); fr++; }
const jump2 = cmp(a, snap(), `drag down (${fr} frames)`); const jumpV2 = lastV;
const ok = jumpV < baseV * 2.5 && jumpV2 < baseV * 2.5 && after < base * 1.6;
console.log(`${ok ? 'OK' : 'NOT OK'} row59 water keeps flowing through a window slide: flow change ${jumpV.toFixed(3)} and ${jumpV2.toFixed(3)} vs ${baseV.toFixed(3)} with no drag`);
console.log(`RESULT base ${(base * 100).toFixed(1)}% jump ${(jump * 100).toFixed(1)}% after ${(after * 100).toFixed(1)}%`);
