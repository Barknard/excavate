// Row 42: no dark square round the Nature Preserve's sim window after a shower. The rain wets the window's ground and
// it dries again there; the far ground must show the same dampness, so along every edge of the window the ground just
// inside (what the window draws: its wetness) and just outside (what the far ground draws: its resting wetness, or the
// shower's, damp.js) match, kind by kind, through the shower and while it dries. node tools/world/harness.mjs
// tools/world/row42.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: +seed });
X.daylight.start(); X.daylight.sessionLength = 1e6;   // play under way (the shower falls only then), and no sunset
run(1);
const s = X.sand, P = X.preserve, st = P.store, W = X.weather;
const far = (x, z) => {   // what the far ground draws at (x, z): its kind and its wetness
  const c = st.cellOf(x, z), g = st.K[c], m = st.M[c] / 255;
  const D = st.damp;
  return { g, m: D && D.at ? D.at(g, m) : m };
};
// along the window's edges: a sample a unit inside and a unit outside, wherever both are dry land of one kind
function seam() {
  const h = s.size / 2, x0 = s.ox - h, x1 = s.ox + h, z0 = s.oz - h, z1 = s.oz + h, d = 1;
  let sum = 0, n = 0, worst = 0;
  const one = (xi, zi, xo, zo) => {
    if (!s.inside(xi, zi)) return;
    const [ci, cj] = s.toCell(xi, zi), k = Math.round(cj) * s.n + Math.round(ci);
    if (s.w[k] > 0.002 || s.shore[k] >= 254 || st.waterAt(xo, zo) > 0) return;
    const f = far(xo, zo);
    if (f.g !== s.mat[k] || f.g === 8 && false) return;
    const diff = Math.abs(s.m[k] - f.m);
    sum += diff; n++; worst = Math.max(worst, diff);
  };
  for (let t = x0 + 2; t < x1 - 2; t += 0.5) { one(t, z0 + d, t, z0 - d); one(t, z1 - d, t, z1 + d); }
  for (let t = z0 + 2; t < z1 - 2; t += 0.5) { one(x0 + d, t, x0 - d, t); one(x1 - d, t, x1 + d, t); }
  return { mean: sum / Math.max(1, n), worst, n };
}
const wetAvg = () => { let a = 0, c = 0; for (let k = 0; k < s.n * s.n; k += 97) if (!s.w[k] && s.shore[k] < 254) { a += s.m[k]; c++; } return a / c; };
const show = (lab) => { const r = seam(); console.log(lab, 'seam wetness gap mean', r.mean.toFixed(3), 'samples', r.n, 'window wetness', wetAvg().toFixed(3), 'rain', X.extras.rain.level.toFixed(2)); r.wet = wetAvg(); return r; };
const base = show('before rain');
W.set('rain', true); W.left = 1e9;
run(45);
const wet = show('after 45 s of rain');
W.set('clear', true); W.left = 1e9;
const res = [wet];
for (const t of [30, 120, 300]) { run(t === 30 ? 30 : t === 120 ? 90 : 180); res.push(show(`${t} s after`)); }
const worst = Math.max(...res.map((r) => r.mean));
// the window drew the shower at all (else nothing was tested)
let wm = 0, wn = 0; for (let k = 0; k < s.n * s.n; k += 97) if (!s.w[k] && s.shore[k] < 254) { wm += s.m[k]; wn++; }
// (with the real rain, weather.js rows 43, 44, the shower is the clouds' water and wets the window less in 45 s, and how much depends on where the clouds drift: 0.05 to 0.12 on seeds 3, 7, 11, 42, 777)
const ok = worst < 0.06 + base.mean && res[0].n > 100 && res[0].wet > base.wet + (W.real ? 0.04 : 0.2);
console.log(ok ? `OK row42 the window's edge matches the far ground through a shower: worst mean gap ${worst.toFixed(3)} (dry ${base.mean.toFixed(3)})` : `NOT OK row42 worst mean gap ${worst.toFixed(3)} (dry ${base.mean.toFixed(3)})`);
process.exit(ok ? 0 : 1);
