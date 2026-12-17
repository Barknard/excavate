// Row 95 (Eddie, Dec 17: "i'm pouring water on snow. nothing..."): in winter the sandbox stands in a snowy yard, so
// water poured with the pour tool (input.pourWater, as a finger holds it) freezes there too, and it freezes on a
// sunny afternoon as well as in the morning (the warm sun only slows it). Pours at the start of a session and again
// late in the afternoon, each at its own spot, and wants ice there within a few seconds of letting go.
// node tools/world/harness.mjs tools/nature/row95s.mjs [seed] [preserve]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', pre = process.argv[3] === 'preserve';
const { X, frame, run } = await boot(`?${pre ? 'preserve=1&' : ''}skip=1&season=winter&seed=${seed}`, { fixedDice: +seed });
X.daylight.start(); X.daylight.sessionLength = 600;
X.weather.set('clear', true); X.weather.left = 1e9;
const s = X.sand, I = X.input, fx = X.particles.waterfx;
if (pre) for (let f = 0; X.preserve.win.busy && f < 6000; f++) frame();
run(3);
const bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
const n = s.n, R = 5;
// a flat, dry spot near (x0, z0): in the preserve on its snow
function spot(x0, z0) {
  const [ci, cj] = s.toCell(x0, z0);
  let best = -1, bd = 1e9;
  for (let j = R + 6; j < n - R - 6; j++) for (let i = R + 6; i < n - R - 6; i++) {
    const k = j * n + i, d = Math.hypot(i - ci, j - cj);
    if (d >= bd || s.w[k] > 0.001 || s.shore[k] >= 200 || s.mat[k] >= 6 || (pre && s.mat[k] !== 4)) continue;
    let flat = true;
    for (let b = -R; b <= R && flat; b++) for (let a = -R; a <= R; a++) { const q = k + b * n + a; if (Math.abs(s.h[q] - s.h[k]) > 0.08 || s.w[q] > 0.001 || (pre && s.mat[q] !== 4)) { flat = false; break; } }
    if (flat) { bd = d; best = k; }
  }
  return best;
}
const near = (k, fn) => { let c = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (fn(k + b * n + a)) c++; return c; };
// hold the pour for `secs` at (x, z) as a finger does (input.js: pourWater(w, dt * 0.9) a frame), then let go and
// watch; returns the seconds from letting go until ice showed there, or 0
function pour(k, secs, label) {
  const [x, z] = s.toWorld(k % n, (k / n) | 0), w = { x, z };
  for (let f = 0; f < secs * 60; f++) { I.pourWater(w, 0.9 / 60, f === 0); frame(); }
  const wet = near(k, (q) => s.w[q] > 0.003);
  let t = 0;
  for (; t < 10; t += 0.25) { if (s.ice !== null && near(k, (q) => s.iced(q)) > 0) break; run(0.25); }
  run(1);
  const ic = s.ice === null ? 0 : near(k, (q) => s.iced(q));
  console.log(`${label}: poured ${secs} s at (${x.toFixed(1)}, ${z.toFixed(1)}) on ${['sand', 'soil', 'gravel', 'clay', 'snow', 'mud'][s.mat[k]] || s.mat[k]}, ${wet} cells under water; ice after ${t} s, ${ic} cells; thaw ${s.thaw.toFixed(2)}; drawn ${fx.iceN}`);
  ok(t < 5 && ic >= 5, `${label}: ice within a few seconds of letting go (${t < 10 ? t + ' s' : 'none in 10 s'}, ${ic} cells)`);
  return ic;
}
const c = X.cam.target;
const k1 = spot(c.x - 3, c.z);
ok(k1 >= 0, 'a flat spot to pour on');
ok(s.thaw === 0, `the morning: no thaw (thaw ${s.thaw})`);
pour(k1, 2, 'morning');
ok(fx.iceMesh.visible && fx.iceN > 0, `the ice draws (${fx.iceN} cells)`);
X.daylight.elapsed = X.daylight.sessionLength * 0.7;
run(2);
ok(s.thaw > 0.5, `late afternoon in the sun (thaw ${s.thaw.toFixed(2)})`);
const k2 = spot(c.x + 3, c.z + 2);
pour(k2, 2, 'afternoon');
// in summer nothing freezes is row95.mjs's control; here: the afternoon ice still thaws once the water is gone
const f0 = s.frozen; run(60);
ok(s.frozen < f0, `with no more water on it, the afternoon sun thaws it slowly (${(f0 - s.frozen).toFixed(3)} melted in 60 s)`);
console.log(bad.length ? `row95s: ${bad.length} failed` : 'row95s: all passed');
process.exit(bad.length ? 1 : 0);
