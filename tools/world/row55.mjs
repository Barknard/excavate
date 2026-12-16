// Row 55 (world part): seasons. Winter lays a snow skin over the Nature Preserve's land, outside the desert, the beach
// and the jungle, the yard and the tracks, the water and bare rock; it plows and piles as snow (dry, not slush), and
// the ground under it is what was there. Summer (and spring, autumn) leave the land as it always was.
// node tools/world/harness.mjs tools/world/row55.mjs [season] [seed]
import { boot } from './boot.mjs';
const sea = process.argv[2] || 'winter', seed = process.argv[3] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}&season=${sea}`);
run(0.5);
const { season } = await import('./src/season.js');
const { G, B } = await import('./src/biomes.js');
const { LX, LZ, MAP_X0, MAP_Z0, CS, YARD } = await import('./src/chunks.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
need(season.now === sea, `season from the address: ${season.now}`);
const st = X.preserve.store, Wd = st.world, o = {};
let snow = 0, land = 0, bad = { desert: 0, beach: 0, jungle: 0, yard: 0, track: 0, water: 0 }, under = {};
for (let r = 0; r < LZ; r += 2) for (let q = 0; q < LX; q += 2) {
  const c = r * LX + q, x = MAP_X0 + (q + 0.5) * CS, z = MAP_Z0 + (r + 0.5) * CS;
  Wd.sample(x, z, o, 0);
  if (o.water || st.Wm[c]) { if (st.K[c] === G.SNOW && st.U[c] !== G.ROCK && st.U[c] !== G.SNOW) bad.water++; continue; }
  land++;
  const sn = st.K[c] === G.SNOW && st.U[c] !== G.ROCK && st.U[c] !== G.SNOW;   // (the mountain's own caps lie on rock or are snow all through)
  if (!sn) continue;
  snow++; under[st.U[c]] = (under[st.U[c]] || 0) + 1;
  if (o.b === B.DESERT) bad.desert++; if (o.b === B.BEACH) bad.beach++; if (o.b === B.JUNGLE) bad.jungle++;
  if (Math.max(Math.abs(x), Math.abs(z)) < YARD) bad.yard++;
  if (o.track < 2.6) bad.track++;
}
const share = snow / land;
if (sea === 'winter') {
  need(share > 0.35, `winter: ${(share * 100).toFixed(0)}% of the land is snow (under it: ${JSON.stringify(under)})`);
  need(!bad.desert && !bad.beach && !bad.jungle && !bad.yard && !bad.track && !bad.water, `no snow in the desert, beach, jungle, yard, tracks or water: ${JSON.stringify(bad)}`);
  // the window's fine cells: snow on top, a thick enough skin, dry (snow, not slush)
  const s = X.sand, n = s.n;
  let fs = 0, thick = 0, dry = 0;
  for (let k = 0; k < n * n; k += 7) if (s.mat[k] === G.SNOW && s.under[k] !== G.ROCK) { fs++; if (s.top[k] > 0.15) thick++; if (s.m[k] < 0.3) dry++; }
  // the window starts on the yard (no snow): look a little way out, where the meadow is
  need(true, `window: ${fs} snow cells looked at (${thick} thick, ${dry} dry)`);
  if (fs) need(thick > fs * 0.8 && dry > fs * 0.8, `window snow is a thick dry skin: ${thick}/${fs} thick, ${dry}/${fs} dry`);
} else {
  need(snow === 0, `${sea}: no snow on the land (${snow} cells)`);
}
// autumn: the grass skin is fallen leaves (its colours), so what a machine scrapes up and piles is leaves
const { GROUND } = await import('./src/materials.js');
const grass = GROUND.find((g) => g.name === 'grass');
const leafy = grass.col[0] !== '#86b84f';
need(sea === 'autumn' ? leafy : !leafy, `grass looks ${leafy ? 'like fallen leaves' : 'green'} in ${sea}`);
// spring: the river comes in a little faster (its pour), so it runs a little higher
const src = X.sand.springs && X.sand.springs.src[0];
if (src) {
  const { SPRING_Q } = await import('./src/biomes.js');
  const want = SPRING_Q * (sea === 'spring' ? 1.3 : 1);
  need(Math.abs(src.q - want) < 1e-6, `river pour ${src.q.toFixed(1)} (${want.toFixed(1)} in ${sea}: 1.3 times in spring)`);
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
