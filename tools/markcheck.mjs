// Play test item 9 (Lane C): a patch painted for a dump truck that is hauling for a digger is that digger's unload spot;
// it stays on show until the truck has tipped a load there, then fades. Passes when the patch shows while the truck is
// away and is gone within a few seconds of the first load tipped near it.
// node tools/world/harness.mjs tools/markcheck.mjs [seed] [secs]
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 1), SECS = +(process.argv[3] || 150);
const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { areaJob } = await import('./src/jobring.js');
const { Region } = await import('./src/region.js');
const E = X.excavator, P = X.marker.paint, p = E.root.position;
E.workArea([{ x: p.x + 1.5, z: p.z + 2 }, { x: p.x + 5, z: p.z + 2 }, { x: p.x + 5, z: p.z + 5.5 }, { x: p.x + 1.5, z: p.z + 5.5 }]);
let T = null, t = 0;
for (; t < 60 && !T; t += 0.5) { run(0.5); T = X.fleet.find((m) => m.kind === 'dumptruck' && m.job && m.job.kind === 'away' && m.job.mate === E); }
if (!T) { console.log('FAIL no truck hauling for the excavator'); process.exit(1); }
// paint a patch for it, about 10 m off the dig, on the sand
const s = X.sand, cx = Math.max(-s.bound + 6, Math.min(s.bound - 6, p.x - 10)), cz = Math.max(-s.bound + 6, Math.min(s.bound - 6, p.z + 4));
const reg = new Region(s.size); reg.stamp(cx, cz, 1.6);
const ok0 = areaJob(T, 'dump', reg, { fleet: X.fleet, sand: s, paint: P });
console.log(`truck ${T.label} at ${t.toFixed(1)} s; patch (${cx.toFixed(1)}, ${cz.toFixed(1)}) taken ${ok0}`);
let shownUntil = null, tipAt = null, gone = null;
for (let k = 0; k < SECS * 2; k++) {
  run(0.5);
  const on = P.shown.has(reg) && !reg.finished && T.dumpMark && T.dumpMark.reg === reg;
  const q = T.root.position;
  if (tipAt === null && T.tilt > 0.3 && Math.hypot(q.x - cx, q.z - cz) < 7) tipAt = k / 2;
  if (on) shownUntil = k / 2;
  else if (gone === null) gone = k / 2;
  if (gone !== null && tipAt !== null) break;
}
console.log(`shown until ${shownUntil} s, mark gone at ${gone} s, first tip at the patch ${tipAt} s`);
const pass = ok0 && (tipAt === null ? gone === null || gone > 100 : gone !== null && gone >= tipAt && gone - tipAt < 8);
console.log(pass ? 'ok   markcheck: the patch stays until the load is tipped there' : 'FAIL markcheck');
process.exit(pass ? 0 : 1);
