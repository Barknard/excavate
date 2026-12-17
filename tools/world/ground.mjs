// The sandbox's starting ground (Eddie, Dec 17: "move them and make them deeper so we can experience digging in different
// conditions and materials"). On a fresh first-day sandbox: every kind (soil, clay, gravel) lies within reach of the
// middle, on top or under a thin cover; a dig at each patch strikes what it should, layer by layer (sand then gravel,
// sand then clay); each starts in its own condition (damp clay, damp soil, soaked mud that stays wet, a dry gravel
// patch, not raised so traffic crosses it) and stays so after two minutes of sun; the excavator and the crane park clear of them, and the very middle is
// left open (the rest of the fleet starts clear of piles, hollows and mud once vehicles.js asks sand.keepOff).
// node tools/world/harness.mjs tools/world/ground.mjs   (MEASURE=1 only prints)
import { boot } from './boot.mjs';
const { X, run } = await boot(`?skip=1`, { fixedDice: 5 });
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9;
const { GROUND, KIND } = await import('./src/materials.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const n = s.n, dx = s.dx, name = (g) => GROUND[g] ? GROUND[g].name : String(g);
const cellXZ = (k) => [s.ox - s.size / 2 + ((k % n) + 0.5) * dx, s.oz - s.size / 2 + (((k / n) | 0) + 0.5) * dx];

// 1. every kind within reach of the middle: on top, or under no more than 0.6 m of something else
const REACH = 14;
for (const kn of ['soil', 'clay', 'gravel']) {
  const g = KIND[kn]; let top = 0, under = 0, near = 1e9;
  for (let k = 0; k < n * n; k++) {
    const [x, z] = cellXZ(k), r = Math.hypot(x - s.ox, z - s.oz);
    const hit = s.mat[k] === g ? 1 : s.under[k] === g && s.top[k] <= 0.6 ? 2 : 0;
    if (!hit) continue;
    if (r < near) near = r;
    if (r <= REACH) { if (hit === 1) top++; else under++; }
  }
  need(top + under > 400, `${kn} within ${REACH} m of the middle: ${((top) * dx * dx).toFixed(0)} m2 on top, ${(under * dx * dx).toFixed(0)} m2 under a thin cover (nearest ${near.toFixed(1)} m)`);
}

// 2. digs: what a bucket strikes going down 10 cm at a time at each spot, and how damp it is at the top
const mo = {};
function dig(x, z, depth = 0.8) {
  const got = [], h0 = s.heightAt(x, z), wet = s.m[s.cellAt(x, z)] / GROUND[s.materialAt(x, z)].mMax;
  for (let d = 0.1; d <= depth + 1e-6; d += 0.1) { mo.mat = -1; const v = s.cutBelow(x, z, 0.3, h0 - d, 1e9, mo); if (v > 0) got.push(mo.mat); }
  return { got, wet, h0 };
}
const say = (r) => r.got.map(name).join(' ');
const at = (x, z) => [s.ox + x, s.oz + z];
const rise = (x, z, R) => { let lo = 1e9; for (let a = 0; a < 6.28; a += 0.4) lo = Math.min(lo, s.heightAt(x + Math.cos(a) * R, z + Math.sin(a) * R)); return s.heightAt(x, z) - lo; };
{
  const [gx, gz] = at(11, -13); const lift = rise(gx, gz, 6.5);
  const lens = dig(...at(2, 9)), ring = dig(...at(-3.2, 7)), clay = dig(...at(-9, 7)), soil = dig(...at(10, 3.5)), mud = dig(...at(-18, 1)), grav = dig(gx, gz);
  console.log(`     gravel layer: ${say(lens)}\n     sand over clay: ${say(ring)}\n     clay hollow: ${say(clay)} (damp ${clay.wet.toFixed(2)})\n     soil: ${say(soil)} (damp ${soil.wet.toFixed(2)})\n     mud: ${say(mud)} (wet ${mud.wet.toFixed(2)})\n     gravel patch: ${say(grav)} (damp ${grav.wet.toFixed(2)}, ${lift.toFixed(2)} m above its foot)`);
  const first = (r, g) => r.got.indexOf(g);
  need(lens.got[0] === KIND.sand && first(lens, KIND.gravel) >= 3 && first(lens, KIND.gravel) <= 6, `a dig near the middle strikes gravel under the sand, ${first(lens, KIND.gravel) * 10 + 10} cm down`);
  need(ring.got[0] === KIND.sand && first(ring, KIND.clay) >= 2 && first(ring, KIND.clay) <= 5, `round the hollow, clay under the sand, ${first(ring, KIND.clay) * 10 + 10} cm down`);
  need(clay.got.every((g) => g === KIND.clay) && clay.wet > 0.35, `the clay hollow is damp clay all the way down (damp ${clay.wet.toFixed(2)})`);
  need(soil.got.every((g) => g === KIND.soil) && soil.wet > 0.25, `the soil patch is damp soil (damp ${soil.wet.toFixed(2)})`);
  need(mud.got.every((g) => g === KIND.soil) && mud.wet > 0.75, `the low spot is soaked mud (wet ${mud.wet.toFixed(2)})`);
  need(grav.got.every((g) => g === KIND.gravel) && grav.wet < 0.05, `the gravel patch is dry gravel all the way down (damp ${grav.wet.toFixed(2)}; it is not raised: the ground's own slope puts it ${lift.toFixed(2)} m above its foot)`);
}

// 3. the excavator's and the crane's homes (always the same) are plain sand 2 m round, the rest of the fleet starts off the
// piles, hollows and the mud (sand.keepOff, once the fleet asks it), and the very middle stays open
{
  const plain = (x, z) => { for (let a = 0; a < 6.28; a += 0.3) for (const r of [0, 1, 2]) { const k = s.cellAt(x + Math.cos(a) * r, z + Math.sin(a) * r); if (k >= 0 && (s.mat[k] !== KIND.sand || s.under[k] !== KIND.sand)) return false; } return true; };
  const fixed = X.fleet.filter((m) => m.kind === 'excavator' || m.kind === 'crane');
  need(fixed.length === 2 && fixed.every((m) => plain(m.home.x, m.home.z) && !s.keepOff(m.home.x, m.home.z, 2)), `the excavator and the crane park on plain sand, clear of the patches`);
  const on = X.fleet.filter((m) => m.home && s.keepOff(m.home.x, m.home.z, 0.5)).map((m) => m.kind);
  console.log(`     machines starting on a pile, hollow or the mud this time: ${on.length ? on.join(', ') : 'none'}`);
  let kinds = 0; for (let k = 0; k < n * n; k++) { const [x, z] = cellXZ(k); if (Math.hypot(x - s.ox, z - s.oz) < 4 && s.mat[k] !== KIND.sand) kinds++; }
  need(kinds === 0, `the middle (4 m round) is open sand (${kinds} cells of other ground)`);
}

// 4. two minutes of sun: the mud stays wet (fed from below), the clay and soil stay damp a while, the gravel dry
run(120);
{
  const wet = (x, z) => { const k = s.cellAt(s.ox + x, s.oz + z); return s.m[k] / GROUND[s.mat[k]].mMax; };
  const mud = wet(-18, 1), clay = wet(-9, 7), soil = wet(10, 3.5);
  need(mud > 0.7 && clay > 0.25 && soil > 0.15, `after two minutes of sun: mud ${mud.toFixed(2)}, clay ${clay.toFixed(2)}, soil ${soil.toFixed(2)}`);
}
console.log(fails.length ? `ground NOT OK (${fails.length})` : 'ground OK');
process.exit(MEASURE() ? 0 : fails.length ? 1 : 0);
function MEASURE() { return !!process.env.MEASURE; }
