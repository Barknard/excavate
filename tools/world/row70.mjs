// Row 70 (Lane W part): the terrain query for route planning (src/ground.js, sand.ground). Checks it knows the yard,
// the tracks, water, steep ground, boulders and trees over the whole preserve; that it reads the live sim window (a
// dug pit and a poured puddle show at once); that tracked and wheeled machines get different costs on soft, wet and
// steep ground; that it matches the sim's own ground feel; and how long a whole-map grid takes.
// node tools/world/harness.mjs tools/world/row70.mjs [seed] [preserve|sandbox]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', mode = process.argv[3] || 'preserve';
const { X, frame, run } = await boot(mode === 'preserve' ? `?preserve=1&skip=1&seed=${seed}` : `?skip=1`);
const s = X.sand, G = s.ground;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { moverOf } = await import('./src/ground.js');
const hr = () => Number(process.hrtime.bigint()) / 1e6;
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const fleet = X.fleet;
const byKind = (k) => fleet.find((m) => m.kind === k);
const truck = moverOf(byKind('dumptruck') || fleet.find((m) => m.spec && m.spec.steer === 'wheel'));
const dozer = moverOf(byKind('bulldozer'));
need(!truck.tracked && dozer.tracked, `movers: dump truck wheeled (max slope ${truck.maxSlope}), bulldozer tracked (max slope ${dozer.maxSlope})`);
const g = {};
// it agrees with the sim's own ground feel where the sim has the ground
let agree = 0, cnt = 0;
for (let q = 0; q < 400; q++) {
  const x = s.ox + (Math.random() - 0.5) * (s.size - 2), z = s.oz + (Math.random() - 0.5) * (s.size - 2);
  G.at(x, z, g); const f = s.groundFeel(x, z, {});
  cnt++; if (g.fine && g.kind === s.materialAt(x, z) && Math.abs(g.firm - f.firm) < 1e-6 && Math.abs(g.grip - f.grip) < 1e-6) agree++;
}
need(agree === cnt, `matches the sim's kind and feel at ${agree} of ${cnt} window points`);
if (mode === 'preserve') {
  const B = s.bound - 1;
  // a whole-map scan, 1 unit cells
  const t0 = hr();
  const grid = G.fillGrid(-B, -B, 2 * B, 2 * B, 1, truck);
  const msGrid = hr() - t0;
  const N = grid.cost.length;
  let wet = 0, steep = 0, out = 0, road = 0, tree = 0, boulder = 0, kinds = new Set();
  for (let k = 0; k < N; k++) { if (grid.water[k] > truck.maxWade) wet++; if (grid.slope[k] > truck.maxSlope) steep++; if (grid.cost[k] === Infinity) out++; kinds.add(grid.kind[k]); }
  for (let j = 0; j < 2 * B; j += 1) for (let i = 0; i < 2 * B; i += 1) { G.at(-B + i + 0.5, -B + j + 0.5, g); if (g.road === 1) road++; if (g.obstacle === 1) tree++; if (g.obstacle === 2) boulder++; }
  console.log(`map ${2 * B} x ${2 * B}: deep water ${wet}, too steep for a truck ${steep}, no way for a truck ${out}, track cells ${road}, tree cells ${tree}, boulder cells ${boulder}, kinds ${[...kinds].sort().join(',')}; grid ${msGrid.toFixed(1)} ms`);
  need(wet > 50 && steep > 50 && road > 300 && tree > 50 && boulder > 5 && kinds.size >= 6, 'the map has water, steep ground, tracks, trees, boulders and six or more kinds');
  need(msGrid < 400, `whole-map grid in ${msGrid.toFixed(0)} ms (under 400 on a laptop)`);
  // yard and track are cheap for a truck
  G.at(0, 0, g); const cYard = G.cost(0, 0, truck);
  need(g.on && g.road === 2 && cYard < 0.8, `yard middle: road ${g.road}, kind ${g.kind}, truck cost ${cYard.toFixed(2)}`);
  // tracked go where wheels may not: count cells only the dozer can drive, and where the truck costs more
  let dozOnly = 0, truckMore = 0, both = 0;
  const gd = G.fillGrid(-B, -B, 2 * B, 2 * B, 1, dozer);
  for (let k = 0; k < N; k++) {
    const a = grid.cost[k], b = gd.cost[k];
    if (a === Infinity && b < Infinity) dozOnly++;
    if (a < Infinity && b < Infinity) { both++; if (a > b + 1e-6) truckMore++; }
  }
  need(dozOnly > 50 && truckMore > both * 0.3, `tracked vs wheeled: ${dozOnly} cells only the dozer can drive; the truck pays more on ${(100 * truckMore / both).toFixed(0)}% of the rest`);
  // coarse grid and the sim window agree near the window's middle (heights within a little, the same kind mostly)
  let dh = 0, same = 0, M = 0;
  const st = s.ground.store;
  for (let q = 0; q < 300; q++) {
    const x = s.ox + (Math.random() - 0.5) * 40, z = s.oz + (Math.random() - 0.5) * 40;
    dh = Math.max(dh, Math.abs(st.heightAt(x, z) - s.heightAt(x, z))); if (st.kindAt(x, z) === s.materialAt(x, z)) same++; M++;
  }
  console.log(`window vs coarse: worst height gap ${dh.toFixed(2)}, same kind ${(100 * same / M).toFixed(0)}%`);
}
// live: a pit dug and a puddle poured in the window show at once
const px = s.ox + 6, pz = s.oz - 9;
G.at(px + 0.9, pz, g); const slope0 = g.slope, c0 = G.cost(px + 0.9, pz, truck);
for (let q = 0; q < 14; q++) s.cutBelow(px, pz, 1.2, s.heightAt(px, pz) - 0.12, 1e9, {});
run(0.2);
G.at(px + 0.9, pz, g); const slope1 = g.slope, c1 = G.cost(px + 0.9, pz, truck);
need(slope1 > slope0 + 0.3 && c1 > c0, `a dug pit shows: wall slope ${slope0.toFixed(2)} -> ${slope1.toFixed(2)}, truck cost ${c0.toFixed(2)} -> ${c1 === Infinity ? 'no way' : c1.toFixed(2)}`);
const wx = s.ox - 8, wz = s.oz + 7;
for (let q = 0; q < 20; q++) { s.addWater(wx, wz, 0.9, 12); frame(); }
G.at(wx, wz, g);
need(g.water > 0.02 && g.wet === 1 && (g.state === 'flooded' || g.water <= 0.1), `a poured puddle shows: water ${g.water.toFixed(3)}, wet ${g.wet}, state ${g.state}`);
// a straight line: across the pit is dearer than beside it
const L1 = G.line(px - 3, pz, px + 3, pz, truck), L2 = G.line(px - 3, pz + 5, px + 3, pz + 5, truck);
need(L1.cost > L2.cost, `straight lines: across the pit ${L1.cost === Infinity ? 'blocked' : L1.cost.toFixed(1)}, beside it ${L2.cost.toFixed(1)}`);
// speed of single queries
const t1 = hr(); let acc = 0;
for (let q = 0; q < 20000; q++) acc += G.cost(s.ox + (q % 97) * 0.5 - 24, s.oz + (q % 89) * 0.5 - 22, truck) < Infinity ? 1 : 0;
const us = (hr() - t1) * 1000 / 20000;
need(us < 15, `one cost query ${us.toFixed(2)} microseconds`);
// outside: off the ground
G.at(mode === 'preserve' ? s.bound + 5 : s.ox + s.size, 0, g);
need(!g.on, 'off the playable ground reads as off');
console.log(`${fails.length ? 'NOT OK' : 'OK'} row70 terrain query (${mode})${fails.length ? ': ' + fails.join('; ') : ''}`);
