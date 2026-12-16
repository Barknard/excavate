// Row 73: a dam across the Nature Preserve's river. The river really runs (sim.js stepSprings): dammed, the stretch
// below drains away (where it leaves the sim window the next stretch takes the water as a stream does, by its depth,
// not by holding a level), the water piles up behind the dam, and a low sand dam spills over and washes out, and the
// river runs on below it again. Seed 11 by default (the live game failed it there).
// node tools/world/harness.mjs tools/nature/row73.mjs [seed] [where along, 0..1]
// (about 6 minutes of game time; run it on its own, not in tools/check.mjs)
import { boot } from './boot.mjs';
const seed = process.argv[2] || '11', frac = +(process.argv[3] || 0.5), lift = 0.2;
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
const along = (k) => { const [x, z] = s.toWorld(k % s.n, (k / s.n) | 0); return [(x - qx) * ux + (z - qz) * uz, -(x - qx) * uz + (z - qz) * ux, Math.hypot(x - qx, z - qz)]; };
// the water up to 14 units above and below the dam's line (the river and anything it floods)
const vols = () => { let u = 0, d = 0; for (let k = 0; k < s.n * s.n; k++) { if (s.w[k] < 0.003) continue; const [a, , r] = along(k); if (r > 14) continue; if (a > 0.7) d += s.w[k]; else if (a < -0.7) u += s.w[k]; } return { u, d }; };
const v0 = vols();
// the dam: sand a hand (lift) above the water, 1.2 wide, right across the channel and on over each bank until the
// ground stands higher than the dam (a dam that stops short on a flat bank is just walked round by the pool)
const top = R.ws[qi] + lift, dam = [];
const reach = (sg) => { let l = R.hw[qi] + 2.5; while (l < 24 && s.heightAt(qx - uz * l * sg, qz + ux * l * sg) < top + 0.05) l += 0.25; return l + 0.5; };
const halfP = reach(1), halfN = reach(-1);
let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1;
for (let k = 0; k < s.n * s.n; k++) {
  const [a, l] = along(k);
  if (Math.abs(a) > 0.6 || l > halfP || l < -halfN || s.h[k] >= top) continue;
  s.h[k] = top; s.w[k] = 0; s.mat[k] = 0; dam.push(k);
  const i = k % s.n, j = (k / s.n) | 0; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
}
s.markDirtyCells(i0, j0, i1, j1); s.wakeCells(i0 - 4, j0 - 4, i1 + 4, j1 + 4);
const crestH = () => { let a = 1e9; for (const k of dam) if (Math.abs(along(k)[1]) < R.hw[qi]) a = Math.min(a, s.h[k]); return a; };
const pond = () => { let a = 0, c = 0; for (const d of [-1.5, -3]) { const x = qx + ux * d, z = qz + uz * d; a += s.surfaceAt(x, z); c++; } return a / c; };
const ws0 = pond();
// the river's surface just below the dam (2 and 4 along the course)
const below = () => { let a = 0; for (const d of [2, 4]) a += s.surfaceAt(qx + ux * d, qz + uz * d); return a / 2; };
const bs0 = below();
let bLow = bs0;
console.log(`dam across the river at (${qx.toFixed(1)}, ${qz.toFixed(1)}): ${dam.length} cells, ${(halfP + halfN).toFixed(1)} long, ${lift} above its water; water above ${v0.u.toFixed(0)}, below ${v0.d.toFixed(0)}`);
let t = 0, spillAt = -1, low = v0.d, pondTop = ws0;
const c0 = crestH();
while (t < 360) {
  run(10); t += 10;
  const v = vols();
  low = Math.min(low, v.d); pondTop = Math.max(pondTop, pond());
  if (spillAt < 0) bLow = Math.min(bLow, below());
  if (spillAt < 0 && v.d > low + v0.d * 0.2) spillAt = t;
  if (t % 30 === 0) console.log(`t=${t} water above ${v.u.toFixed(0)} below ${v.d.toFixed(0)}, pool surface ${pond().toFixed(2)}, dam crest ${crestH().toFixed(2)}`);
  if (spillAt > 0 && t >= spillAt + 90) break;
}
const v1 = vols();
// drained: most of its water gone, or (where a riffle further down holds a pool of its own, as a real one does) its
// surface fallen well below where the river ran
// (with the river at twice its first flow the pool spills in a minute or two, sooner than a long stretch below can
// empty: by then it has lost a third or more of its water)
ok(low < v0.d * 0.5 || (low < v0.d * 0.7 && bs0 - bLow > 0.05), `with the river dammed the stretch below drained (down to ${low.toFixed(0)} of ${v0.d.toFixed(0)}, its surface ${(bs0 - bLow).toFixed(2)} lower)`);
ok(pondTop > ws0 + 0.12, `the pool rose ${(pondTop - ws0).toFixed(2)} behind the dam`);
ok(spillAt > 0 && spillAt <= 150, spillAt > 0 ? `it spilled over the dam ${spillAt} s after damming` : 'it spilled over the dam');
ok(crestH() < c0 - 0.3, `the running water cut the sand dam down (crest ${c0.toFixed(2)} to ${crestH().toFixed(2)})`);
ok(v1.d > v0.d * 0.6, `the river runs on below the dam again (${v1.d.toFixed(0)} of ${v0.d.toFixed(0)})`);
console.log(bad.length ? `${bad.length} FAILED` : 'all row 73 checks passed');
process.exit(bad.length ? 1 : 0);
