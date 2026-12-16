// Rows 82 and 83 (world): a bulldozer's blade (sim.js bladePush) pushed along one lane, pass after pass, on bumpy ground.
// Per pass: does the sand it cuts really leave the lane (the lane's ground goes down by about what it carried off,
// none made or lost), where it went (the pile at the end, the ridges beside the lane, back onto the cut), and how
// level the lane is behind the blade. Two cut depths: a painted level well under the ground (a real cut) and the
// default 2 cm under the ground at the start of a pass (bulldozer.js with no painted level).
// Usage: node tools/world/harness.mjs tools/world/dozerpath.mjs [--json]
import { boot } from './boot.mjs';
const { X } = await boot('?newmachines=1', { fixedDice: 5 });
const s = X.sand, n = s.n, dx = s.dx;
const rows = [], fails = [];
// a clear patch, away from the machines
let x0 = s.ox - 9, z0 = s.oz - 9;
for (const m of X.fleet) { const p = m.root.position; if (Math.hypot(p.x - x0, p.z - z0 - 5) < 7) { x0 = s.ox + 9; z0 = s.oz - 9; } }
const LEN = 9, HALF = 2.3 / 2 - 0.08, SPEED = 1.45, DT = 1 / 60;
const cellsIn = (fn) => { const out = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [x, z] = [(i + 0.5) * dx - s.size / 2 + s.ox, (j + 0.5) * dx - s.size / 2 + s.oz]; if (fn(x - x0, z - z0)) out.push(j * n + i); } return out; };
// regions in the lane's frame (u across from its middle, v along from its start)
const LANE = cellsIn((u, v) => Math.abs(u) < HALF - 0.15 && v > 1.0 && v < LEN - 1.0);
// the path the blade leaves: its width less the cut's walls, which slump to the sand's angle of repose
const PATH = cellsIn((u, v) => Math.abs(u) < HALF - 0.45 && v > 1.0 && v < LEN - 1.0);
const SIDES = cellsIn((u, v) => Math.abs(u) >= HALF - 0.15 && Math.abs(u) < HALF + 1.2 && v > -0.5 && v < LEN + 1.5);
const AHEAD = cellsIn((u, v) => Math.abs(u) < HALF + 1.2 && v >= LEN - 1.0 && v < LEN + 4);
const BEHIND = cellsIn((u, v) => Math.abs(u) < HALF + 1.2 && v < 1.0 && v > -3);
const ALL = cellsIn((u, v) => Math.abs(u) < HALF + 3 && v > -4 && v < LEN + 6);
const FLAT = cellsIn((u, v) => Math.abs(u) < HALF + 9 && v > -10 && v < LEN + 12);   // (levelled well past what is measured)
let BASE = 0; for (const k of FLAT) BASE += s.h[k]; BASE /= FLAT.length;
console.log('base', BASE.toFixed(2));
const vol = (ks) => { let a = 0; for (const k of ks) a += s.h[k]; return a * dx * dx; };
const stat = (ks) => { let a = 0, b = 0; for (const k of ks) { a += s.h[k]; b += s.h[k] * s.h[k]; } const m = a / ks.length; return { mean: m, sd: Math.sqrt(Math.max(0, b / ks.length - m * m)) }; };
function ground(seed) {
  // the patch: a level base with soft bumps of about 10 cm, plain sand
  let r = seed; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const bumps = Array.from({ length: 14 }, () => [(rnd() - 0.5) * 5, rnd() * (LEN + 4) - 2, 0.5 + rnd() * 0.9, (rnd() - 0.4) * 0.2]);
  for (const k of FLAT) {
    const i = k % n, j = (k / n) | 0, u = (i + 0.5) * dx - s.size / 2 + s.ox - x0, v = (j + 0.5) * dx - s.size / 2 + s.oz - z0;
    let h = BASE; for (const [bu, bv, br, bh] of bumps) h += bh * Math.exp(-((u - bu) ** 2 + (v - bv) ** 2) / (br * br));
    s.h[k] = h; s.mat[k] = 0; if (s.m) s.m[k] = 0.15; if (s.pack) s.pack[k] = 0; if (s.rock) s.rock[k] = 0;
  }
  const [a, b] = s.toCell(x0 - 12, z0 - 12), [c, d] = s.toCell(x0 + 12, z0 + LEN + 13);
  s.markDirtyCells(Math.floor(a), Math.floor(b), Math.ceil(c), Math.ceil(d));
  if (s.wakeCells) s.wakeCells(Math.floor(a / 16), Math.floor(b / 16), Math.ceil(c / 16), Math.ceil(d / 16));
  for (let f = 0; f < 240; f++) s.settle();
}
function pass(cutUnder, painted) {
  // the blade's middle runs up the lane; its cut: as bulldozer.js pushTool (the ground across the blade at the start)
  let g = 0; for (let q = 0; q < 5; q++) g += s.heightAt(x0 + (-1 + q * 0.5) * (HALF - 0.12), z0 - 0.2);
  const g0 = g / 5, cut = painted != null ? Math.max(BASE - painted, g0 - 0.4) : g0 - cutUnder;
  const st = { band: 1.3 }, B = {};   // (as bulldozer.js: the strip to its tracks)
  const T0 = s.totalSand();
  const v0 = vol(ALL), lane0 = stat(LANE), path0 = stat(PATH), ahead0 = vol(AHEAD), side0 = vol(SIDES), behind0 = vol(BEHIND);
  let got = 0, top = 0, side = 0;
  for (let v = -0.2; v < LEN; v += SPEED * DT) {
    got += s.bladePush(st, x0, z0 + v, 0, 1, HALF, cut, 0.62, B); top += B.top || 0; side += B.side || 0;
    s.settle();
  }
  for (let f = 0; f < 120; f++) s.settle();   // the blade backs off; the pile slumps
  const lane1 = stat(LANE), path1 = stat(PATH), laneDrop = (lane0.mean - lane1.mean);
  return { cut: +cut.toFixed(3), cutUnder: +(g0 - cut).toFixed(3), carried: +(got * dx * dx).toFixed(2), laneDown: +laneDrop.toFixed(3), laneVol: +(laneDrop * LANE.length * dx * dx).toFixed(2),
    ahead: +(vol(AHEAD) - ahead0).toFixed(2), sides: +(vol(SIDES) - side0).toFixed(2), behind: +(vol(BEHIND) - behind0).toFixed(2), overTop: +(top * dx * dx).toFixed(2), offEnds: +(side * dx * dx).toFixed(2),
    made: +(vol(ALL) - v0).toFixed(3), madeAll: +((s.totalSand() - T0) * dx * dx).toFixed(3), pathSdBefore: +path0.sd.toFixed(3), pathSd: +path1.sd.toFixed(3), laneSd: +lane1.sd.toFixed(3), laneAboveCut: +(lane1.mean - cut).toFixed(3) };
}
for (const [name, cutUnder, painted] of [['painted level 0.3 under', 0, 0.3], ['no level (2 cm a pass)', 0.02, null]]) {
  ground(11);
  const ps = []; for (let p = 0; p < 3; p++) ps.push(pass(cutUnder, painted));
  rows.push({ name, passes: ps });
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else for (const r of rows) { console.log(r.name); for (const p of r.passes) console.log('  ' + JSON.stringify(p)); }
// what a pass should do: keep every grain, take the lane down by about what it carried off, leave the path level
for (const r of rows) for (const [i, p] of r.passes.entries()) {
  if (Math.abs(p.made) > 0.05) fails.push(`${r.name} pass ${i + 1}: sand made or lost ${p.made} m3`);
}
const P = rows[0].passes[0];
if (!(P.laneDown > 0.15)) fails.push(`a 0.3 m cut took the lane down only ${P.laneDown} m`);
if (!(P.pathSd < 0.04)) fails.push(`the path behind a cut is not level (height spread ${P.pathSd} m)`);
if (!(P.ahead > 0.5 * P.laneVol)) fails.push(`what left the lane did not end up ahead of it (lane ${P.laneVol} m3, ahead ${P.ahead})`);
console.log(fails.length ? fails.map((f) => 'FAIL ' + f).join('\n') : 'dozerpath: the cut leaves the lane, ends up ahead, the lane comes out level');
if (fails.length) process.exitCode = 1;
