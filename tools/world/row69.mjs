// Row 69 (Lane W part): visuals from the ground being worked, by kind and wetness. Lays a small patch of each kind
// of ground at a given wetness, works it with a bucket-teeth spray, and reads back what flew: dust (and its colour),
// wet clods, snow powder, extra stones, rock chips, green turf bits, splashes. Each case must give its own look,
// and a falling tree must throw wood chips at its foot.
// node tools/world/harness.mjs tools/world/row69.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: 4242 });
const s = X.sand, n = s.n, P = X.particles, G = P.grains;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const DUST = 2, GRAIN = 1, DROPLET = 7, MIST = 6;

function patch(x, z, r, g, m, w = 0) {
  const [ci, cj] = s.toCell(x, z), rc = r / s.dx, h0 = s.heightAt(x, z);
  for (let j = Math.floor(cj - rc); j <= cj + rc; j++) for (let i = Math.floor(ci - rc); i <= ci + rc; i++) {
    const k = j * n + i;
    s.h[k] = h0; s.setGround(k, g, g); s.m[k] = m; s.pack[k] = 128;
    if (w) s.setWaterCell(k, w); else s.w[k] = 0;
  }
  s.wakeCells(Math.floor(ci - rc - 1), Math.floor(cj - rc - 1), Math.ceil(ci + rc + 1), Math.ceil(cj + rc + 1));
  return h0;
}
// work (x, z) like bucket teeth, reps times, and read back the pool: counts and mean colours by kind of particle
function work(x, z, y, reps = 12, fn) {
  P.clear();
  for (let q = 0; q < reps; q++) (fn ? fn() : P.spray({ x, y, z }, 6));
  const o = { dust: 0, clods: 0, specks: 0, drops: 0, grains: G.alive, dc: [0, 0, 0], sc: [0, 0, 0] };
  for (let i = 0; i <= P.hi; i++) {
    const k = P.kind[i], c = [P.col[i * 3], P.col[i * 3 + 1], P.col[i * 3 + 2]];
    if (k === DUST) { o.dust++; for (let q = 0; q < 3; q++) o.dc[q] += c[q]; }
    else if (k === GRAIN) { if (P.size[i] >= 0.125) o.clods++; else { o.specks++; for (let q = 0; q < 3; q++) o.sc[q] += c[q]; } }
    else if (k === DROPLET || k === MIST) o.drops++;
  }
  if (o.dust) o.dc = o.dc.map((v) => v / o.dust); if (o.specks) o.sc = o.sc.map((v) => v / o.specks);
  return o;
}
const fmt = (c) => c.map((v) => v.toFixed(2)).join(' ');
const R = {};
const cases = [
  ['dry sand', 0, 0.05], ['damp sand', 0, 0.5], ['soupy sand', 0, 1], ['dry soil', 1, 0.05], ['mud soil', 1, 1],
  ['slick clay', 3, 0.7], ['dry clay', 3, 0.05], ['snow', 4, 0.3], ['gravel', 2, 0.05], ['rock', 6, 0.05], ['grass', 8, 0.3],
];
let q = 0;
for (const [name, g, m] of cases) {
  const x = s.ox - 24 + (q % 6) * 8, z = s.oz - 16 + Math.floor(q / 6) * 10; q++;
  const y = patch(x, z, 1.5, g, m);
  R[name] = work(x, z, y);
  const o = R[name];
  console.log(`     ${name.padEnd(11)} dust ${String(o.dust).padStart(3)} (${fmt(o.dc)}), clods ${String(o.clods).padStart(3)}, specks ${String(o.specks).padStart(3)} (${fmt(o.sc)}), grains ${o.grains}, drops ${o.drops}`);
}
{ const x = s.ox + 20, z = s.oz + 14, y = patch(x, z, 1.5, 0, 1, 0.12); R.water = work(x, z, y + 0.12); console.log(`     in water    drops ${R.water.drops}, dust ${R.water.dust}`); }
{ const x = s.ox + 20, z = s.oz - 14, y = patch(x, z, 1.5, 0, 0.2); R.wood = work(x, z, y, 3, () => P.woodChips({ x, y: y + 0.3, z }, 8, 1)); console.log(`     tree foot   specks ${R.wood.specks} (${fmt(R.wood.sc)}), dust ${R.wood.dust} (${fmt(R.wood.dc)})`); }

need(R['dry sand'].dust > 0 && R['damp sand'].dust === 0, `dry sand puffs dust (${R['dry sand'].dust}), damp sand holds together (${R['damp sand'].dust})`);
need(R['soupy sand'].clods > 3 && R['soupy sand'].dust === 0 && R['mud soil'].clods > 3 && R['mud soil'].dust === 0 && R['slick clay'].clods > 3,
  `soupy sand, mud and slick clay throw wet clods and no dust (${R['soupy sand'].clods}, ${R['mud soil'].clods}, ${R['slick clay'].clods})`);
need(R['dry soil'].dust > 0 && R['dry soil'].dc[0] < R['dry sand'].dc[0] - 0.05, `dry soil's dust is darker than sand's (${R['dry soil'].dc[0].toFixed(2)} vs ${R['dry sand'].dc[0].toFixed(2)} red)`);
need(R.snow.dust > 0 && R.snow.dc[2] > 0.97 && R.snow.dc[0] > 0.94, `snow gives white powder (${fmt(R.snow.dc)})`);
need(R.gravel.grains > R['dry sand'].grains * 1.2, `gravel throws extra stones (${R.gravel.grains} grains vs ${R['dry sand'].grains} for sand)`);
need(R.rock.specks > 5 && Math.abs(R.rock.sc[0] - R.rock.sc[2]) < 0.06 && R.rock.dust > 0, `rock gives grey chips (${fmt(R.rock.sc)}) and rock dust`);
need(R.grass.specks > 5 && R.grass.sc[1] > R.grass.sc[0] + 0.08, `grass throws torn green bits (${fmt(R.grass.sc)})`);
need(R.water.drops > 5, `working in standing water splashes (${R.water.drops} drops)`);
need(R.wood.specks > 10 && R.wood.dust > 0 && R.wood.sc[0] > R.wood.sc[2] + 0.2, `a falling tree throws wood chips and sawdust (${fmt(R.wood.sc)})`);
// every case looks different from every other by what flies (a rough signature)
const sig = (o) => [o.dust > 0, o.clods > 3, o.drops > 5, o.specks > 5 && o.sc[1] > o.sc[0] + 0.08, o.dust > 0 && o.dc[2] > 0.97, Math.round(o.dc[0] * 10), Math.round(o.sc[0] * 10)].join();
const sigs = new Set(Object.values(R).map(sig));
need(sigs.size >= 10, `${sigs.size} different looks across ${Object.keys(R).length} cases`);
console.log(fails.length ? `row69 NOT OK (${fails.length})` : 'row69 OK');
process.exit(fails.length ? 1 : 0);
