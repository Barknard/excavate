// Perf pass: the sandbox water draws only its wet blocks and the ring round them (terrain.js wetIndex). Checks that
// every quad with any water showing is drawn, through pours that spread, a dig that drains, and a dry-out, and that a
// dry sandbox draws next to nothing (only the beach's sea strip).
// node tools/world/harness.mjs tools/world/perfwater.mjs [seed]
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 7);
const { X, run } = await boot('', { fixedDice: seed });
const S = X.sand, T = X.terrain, n = S.n, q = n - 1;
let bad = 0;
const check = (what) => {
  const idx = T.widx.array, cnt = T.water.geometry.drawRange.count, wp = T.wpos.array, h = S.h;
  const drawn = new Uint8Array(q * q);
  for (let o = 0; o < cnt; o += 6) { const a = idx[o], j = (a / n) | 0, i = a % n; drawn[j * q + i] = 1; }
  let need = 0, missed = 0;
  // a vertex shows water when its surface sits above the sand (dry vertices are tucked 0.03 under it)
  const shows = (k) => wp[k * 3 + 1] > h[k] - 0.01;
  for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) {
    const a = j * n + i;
    if (shows(a) || shows(a + 1) || shows(a + n) || shows(a + n + 1)) { need++; if (!drawn[j * q + i]) missed++; }
  }
  const tri = cnt / 3;
  console.log(`${missed ? 'BAD' : 'ok '} ${what}: ${need} quads show water, ${missed} not drawn; water draws ${Math.round(tri / 1000)}k triangles (all ${Math.round(q * q * 2 / 1000)}k)`);
  if (missed) bad++;
  return tri;
};
run(1); const f0 = S.frame; run(0.5); console.log('sim frames in 0.5 s', S.frame - f0);
const dry = check('fresh sandbox');
S.addWater(4, 4, 1.2, 8); run(0.2); { const [ci, cj] = S.toCell(4, 4).map(Math.round), k = cj * n + ci; console.log('cell', ci, cj, 'w', S.w[k], 'h', S.h[k], 'wpos', T.wpos.array[k * 3 + 1], 'T is', T.constructor.name, T === X.terrain, 'mesh pos', T.pos.array[k*3+1]); } check('a pour, just after');
run(3); check('the pour spread');
S.addWater(-6, 8, 2, 25); S.addWater(10, -9, 1.5, 15); run(2); check('two more pours');
S.cutBelow(-6, 10, 2.5, S.heightAt(-6, 10) - 1.2, 50); run(2); check('a hole dug beside a pond');
run(20); check('20 s later');
// the box from the side: drain it all (everything but the sea goes)
for (let k = 0; k < n * n; k++) if (S.shore && S.shore[k] === 255) continue; else if (S.w[k] > 0) S.setWaterCell(k, 0);
S.wakeCells(0, 0, n - 1, n - 1); run(2);
const after = check('everything but the sea dried');
X.terrain.updateAll(); check('a full redraw');
if (after > dry * 1.5 + 2000) { console.log(`BAD the water did not shrink back (${after} triangles, ${dry} at the start)`); bad++; }
console.log(bad ? `FAIL ${bad}` : 'OK');
process.exit(bad ? 1 : 0);
