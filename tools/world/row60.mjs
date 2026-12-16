// Row 60 (ground half): the rock round the preserve's spring (geology.js). Checks the ground as laid (a shelf of bare
// rock round the pool's upslope side, a head pool on it with a notch to the lip, a sheer face down to the pool, the
// pool scoured deeper under the fall, boulders along the banks, all bare rock), then puts the sim window on the
// spring and runs it: the spring must rise in the head pool, spill over the lip, keep the pool full and the river
// running on downstream, and the rock must still stand afterwards.
// node tools/world/harness.mjs tools/world/row60.mjs [seed] [seconds]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', secs = +(process.argv[3] || 40);
const { X, frame, run } = await boot(`?preserve=1&skip=1&seed=${seed}`);
const P = X.preserve, st = P.store, geo = st.geo, R = st.world.river, S = R.spring, s = X.sand, W = P.win;
X.weather.set('clear', true); X.weather.left = 1e9;
const bad = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad.push(m); };
ok(geo && geo.on, 'the rock is laid round the spring');
ok(st.genMs < 2500, `the world is made in ${st.genMs} ms`);
const pt = (rho, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a); return [S.x + (geo.ux * c - geo.uz * sn) * rho, S.z + (geo.ux * sn + geo.uz * c) * rho]; };
ok(geo.boulders.length >= 15, `${geo.boulders.length} boulders`);
let rockKind = 0;
for (const b of geo.boulders) if (st.kindAt(b.x, b.z) === 6) rockKind++;
ok(rockKind >= geo.boulders.length * 0.6, `${rockKind} of them rock on the coarse ground`);

// the window on the spring
X.cam.follow = null; X.cam.view = 'close';
const aim = pt(1, 0);
let f = 0;
while ((!s.inside(geo.hx, geo.hz, 1.5) || !s.inside(S.x - geo.ux * 8, S.z - geo.uz * 8, 1) || W.busy) && f < 4000) { X.cam.target.set(aim[0], 4, aim[1]); frame(); f++; }
ok(s.inside(geo.hx, geo.hz, 1.5), `the sim window holds the spring and its head pool (${f} frames)`);
const H = (x, z) => s.heightAt(x, z), Wd = (x, z) => s.sample(s.w, x, z);
const shelf = pt(S.r + 1.2, 45), shelf2 = pt(S.r + 1.2, -45), face = pt(S.r + 0.05, 30);
const h0 = { shelf: H(...shelf), shelf2: H(...shelf2), face: H(...face) };
console.log('pool water', S.ws.toFixed(2), 'head pool water', geo.hws.toFixed(2), 'shelf', h0.shelf.toFixed(2), h0.shelf2.toFixed(2), 'lip', H(...geo.fall.lip).toFixed(2), 'foot bed', H(...geo.fall.foot).toFixed(2), 'pool middle bed', H(S.x, S.z).toFixed(2));
ok(h0.shelf > geo.hws && h0.shelf2 > geo.hws, 'the shelf stands above the head pool');
ok(H(...geo.fall.lip) > S.ws + 1, 'the lip stands over a unit above the pool');
ok(H(...geo.fall.foot) < H(S.x, S.z) - 0.05 || H(...geo.fall.foot) < S.ws - 0.4, 'the pool is deepest under the fall');
// the face: sheer (a big rise over a short way, up from the pool to the shelf)
const fIn = pt(S.r - 0.3, 0), fOut = pt(S.r + 0.45, 0);
ok(H(...fOut) - H(...fIn) > 1.1, `the face rises ${(H(...fOut) - H(...fIn)).toFixed(2)} over 0.75 units`);
const [fi, fj] = s.toCell(...fOut), rk = s.rock[Math.round(fj) * s.n + Math.round(fi)];
ok(Math.abs(rk - H(...fOut)) < 0.02, 'the shelf is bare rock in the sim');

// run it: water in the head pool, over the lip, the pool full, the river running
run(secs);
const head = Wd(geo.hx, geo.hz), lipW = Wd(...pt(S.r + 0.6, 0)), pool = Wd(S.x, S.z), foot = Wd(...geo.fall.foot);
// the river below the pool: wet all along (points 6 to 20 units down, those in the window)
let rin = 0, rwet = 0;
for (let k = 6; k <= Math.min(20, R.pts.length - 1); k++) { const p = R.pts[k]; if (!s.inside(p[0], p[1], 0)) continue; rin++; if (Wd(p[0], p[1]) > 0.01) rwet++; }
console.log(`after ${secs} s: head pool ${head.toFixed(3)}, notch ${lipW.toFixed(3)}, foot ${foot.toFixed(3)}, pool middle ${pool.toFixed(3)}, river wet at ${rwet} of ${rin} points downstream`);
ok(head > 0.15, 'water stands in the head pool');
ok(lipW > 0.01, 'water runs through the notch to the lip');
ok(pool > 0.25 && foot > 0.3, 'the pool stays full');
ok(rwet >= rin * 0.85, 'the river runs on downstream');
ok(H(S.x, S.z) + pool > S.ws - 0.03, `the sill holds the pool at its level (${(H(S.x, S.z) + pool).toFixed(2)} for ${S.ws.toFixed(2)})`);
// the water goes over the lip only (not over the whole shelf's edge)
let spill = 0, at = [];
for (let deg = -64; deg <= 64; deg += 4) {
  const [x, z] = pt(S.r + 0.3, deg), cr = Math.abs((S.r + 0.3) * Math.sin(deg * Math.PI / 180));
  if (cr > geo.fall.width / 2 + 0.35 && Wd(x, z) > 0.01) { spill++; at.push(deg); }
}
ok(spill === 0, 'nothing spills over the shelf outside the lip' + (spill ? ' (at ' + at.join(', ') + ' degrees)' : ''));
const moved = Math.max(Math.abs(H(...shelf) - h0.shelf), Math.abs(H(...shelf2) - h0.shelf2));
ok(moved < 0.03, `the shelf still stands (moved ${moved.toFixed(3)})`);
console.log(bad.length ? 'NOT OK row60 ' + bad.join('; ') : `OK row60 (seed ${seed}) rock shelf, head pool, lip and fall, scoured pool and ${geo.boulders.length} boulders; the water runs over it`);
process.exit(bad.length ? 1 : 0);
