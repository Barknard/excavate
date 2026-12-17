// Row 79 (Lane C): a brush stroke stays drawn on top of the ground until its work is done, even when the ground rises
// through it. Eddie: "For brush strokes for dig or level, etc. Even if elevation goes up, it should be shown the brush
// stroke on top most layer until activity is done for that area." Paints a stroke on the sand, raises a heap under it in
// steps (as a fill or a tipped load does, quickly: 0.03 m a frame, 1.2 m in all), then digs part of it away again, and after
// every frame looks at each painted quad of the paint mesh: a sand cell standing above the paint there is buried paint.
// Passes when no painted cell is buried once the sand has been still for 5 frames, at most 3% for a frame or two while
// the heap rises, and the paint never floats more than 0.35 m over the sand on average (it follows a dig down too).
// node tools/world/harness.mjs tools/paintcheck.mjs [seed]
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 1);
const { X, frame, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const S = X.sand, P = X.marker.paint, n = S.n, B = n / S.nb;
// a clear spot: no machine within 8 m
let cx = 0, cz = 0;
for (let t = 0; t < 200; t++) {
  const x = (Math.sin(t * 12.9898 + seed) * 0.5) * (S.size - 20), z = (Math.cos(t * 78.233 + seed) * 0.5) * (S.size - 20);
  if (X.fleet.every((m) => !m.root || Math.hypot(m.root.position.x - x, m.root.position.z - z) > 9)) { cx = x; cz = z; break; }
}
// a fill stroke being painted (the finger still down, so the paint stays on show however long the test takes)
P.begin({ x: cx - 2.5, z: cz }, 1.4);
for (let i = 1; i <= 10; i++) P.to({ x: cx - 2.5 + i * 0.5, z: cz + Math.sin(i * 0.6) * 0.6 });
run(0.2);
const reg = P.stroke.region;
const raise = (dh, r) => {   // a heap round the stroke's middle, dh at its top, r across
  const [fi, fj] = S.toCell(cx, cz), R = Math.ceil(r / S.dx);
  for (let j = Math.max(0, Math.round(fj) - R); j <= Math.min(n - 1, Math.round(fj) + R); j++)
    for (let i = Math.max(0, Math.round(fi) - R); i <= Math.min(n - 1, Math.round(fi) + R); i++) {
      const d = Math.hypot(i - fi, j - fj) * S.dx / r;
      if (d >= 1) continue;
      // a lumpy heap: a tipped load is not a smooth dome
      const k = j * n + i, bump = (1 - d * d) * (0.75 + 0.25 * Math.sin(i * 1.7) * Math.cos(j * 1.3));
      S.h[k] = Math.max(0.05, S.h[k] + dh * bump);
      const b = ((j / B) | 0) * S.nb + ((i / B) | 0);
      S.awake[b] = 1; if (S.dirty) S.dirty[b] = 1;
    }
};
// how much of the paint the sand covers now, and how high the paint floats over it
function look() {
  const e = P.shown.get(reg);
  if (!e || !e.mesh || !e.mesh.visible) return { buried: 1, painted: 0, float: 0, none: true };
  const g = e.mesh.geometry, pos = g.attributes.position.array, col = g.attributes.color.array, nx = e.nx, nz = e.nz;
  let painted = 0, buried = 0, fl = 0, fn = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    if (Math.min(col[a * 4 + 3], col[b * 4 + 3], col[c * 4 + 3], col[d * 4 + 3]) < 0.2) continue;   // only well painted quads
    const x0 = pos[a * 3], z0 = pos[a * 3 + 2], x1 = pos[d * 3], z1 = pos[d * 3 + 2];
    const [ci0, cj0] = S.toCell(x0, z0), [ci1, cj1] = S.toCell(x1, z1);
    for (let cj = Math.ceil(cj0); cj <= Math.floor(cj1); cj++) for (let ci = Math.ceil(ci0); ci <= Math.floor(ci1); ci++) {
      if (ci < 0 || cj < 0 || ci >= n || cj >= n) continue;
      const tx = (ci - ci0) / Math.max(1e-6, ci1 - ci0), tz = (cj - cj0) / Math.max(1e-6, cj1 - cj0);
      // the quad is two triangles (a c b, b c d): the paint's height over this cell
      const ya = pos[a * 3 + 1], yb = pos[b * 3 + 1], yc = pos[c * 3 + 1], yd = pos[d * 3 + 1];
      const y = tx + tz <= 1 ? ya + (yb - ya) * tx + (yc - ya) * tz : yd + (yc - yd) * (1 - tx) + (yb - yd) * (1 - tz);
      const k = cj * n + ci, top = S.h[k] + S.w[k];
      painted++;
      if (top > y + 0.002) buried++;
      fl += y - top; fn++;
    }
  }
  return { buried: painted ? buried / painted : 0, painted, float: fn ? fl / fn : 0 };
}
let worst = 0, settledBad = 0, floatMax = 0;
const steps = [];
// rise: 5 quick lifts (0.03 m a frame for 8 frames each: a tipped load rises about that fast), each followed by a
// still spell; then a dig takes 0.5 m away
const phases = [...Array(5).fill(0.03), -0.5];
for (const dh of phases) {
  for (let f = 0; f < (dh > 0 ? 8 : 1); f++) { raise(dh > 0 ? dh : dh, 2.2); frame(); const L = look(); worst = Math.max(worst, L.buried); }
  for (let f = 0; f < 5; f++) frame();
  const L = look();
  steps.push(`${dh > 0 ? '+' : ''}${(dh > 0 ? dh * 8 : dh).toFixed(2)} m: buried ${(L.buried * 100).toFixed(1)}% of ${L.painted}, floats ${L.float.toFixed(3)} m`);
  if (L.buried > 0) settledBad++;
  floatMax = Math.max(floatMax, L.float);
}
for (const s of steps) console.log('  ' + s);
console.log(`paint: worst frame ${(worst * 100).toFixed(1)}% buried, ${settledBad} still spells with buried paint, floats up to ${floatMax.toFixed(3)} m`);
const pass = settledBad === 0 && worst <= 0.03 && floatMax < 0.35;
console.log(pass ? 'ok   paintcheck: the stroke stays on top of the rising ground' : 'FAIL paintcheck');
process.exit(pass ? 0 : 1);
