// Row 58 (Lane W part): the hand picks up a standing tree whole and sets it down again (fell.js liftTree / release).
// A tree is lifted out of the flora (no stump, no fall), carried, planted upright somewhere else, lifted again, then
// thrown down (it goes over where it stands and lies as a log, no stump). A planted tree tips when its ground is dug
// out from under it, and when a machine pushes into it. The world as new brings every tree back where it grew.
// node tools/world/harness.mjs tools/world/row58.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: 12345 });
const s = X.sand, F = X.preserve.flora, D = X.preserve.fell, P = X.fleet.props;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const step = (sec) => run(Math.round(sec * 60));

// standing trees inside the sim window, clear of the machines
function trees(kinds = ['pine', 'leafy', 'bigtree', 'palm', 'snowpine'], lim = s.size / 2 - 6) {
  const out = [];
  for (const kind of kinds) {
    const k = F.kinds[kind];
    if (!k) continue;
    const it = k.items;
    for (let i = 0; i < it.n; i++) {
      if (!it.alive[i] || Math.abs(it.x[i] - s.ox) > lim || Math.abs(it.z[i] - s.oz) > lim) continue;
      if (X.fleet.some((m) => m.root && Math.hypot(m.root.position.x - it.x[i], m.root.position.z - it.z[i]) < 9)) continue;
      out.push({ kind, i, x: it.x[i], z: it.z[i] });
    }
  }
  return out;
}
let list = trees();
if (list.length < 3) {   // the window over a wooded area
  const k = F.kinds.pine.items;
  X.preserve.goTo ? X.preserve.goTo(k.x[0], k.z[0]) : null;
  step(1);
  list = trees();
}
need(list.length >= 3, `standing trees in the window to try (${list.length})`);
const a = list[0];
const pool = (t) => D.pools[t.model];

// 1. lift
const felled0 = D.counts.felled, stumps0 = D.stumps.length;
let t0 = process.hrtime.bigint();
const t = P.liftTree(a.x + 0.15, a.z - 0.1, 0.6);
const liftMs = Number(process.hrtime.bigint() - t0) / 1e6;
need(t && t.k === 'tree' && t.kind === a.kind, `liftTree finds the ${a.kind} near the finger`);
need(t && t.st === 'held' && t.loose && t.obj && t.spec.heavy && t.spec.prop && t.spec.h > 1 && t.spec.r > 0.3,
  `a held toy with height ${t && t.spec.h.toFixed(2)} and crown ${t && t.spec.r.toFixed(2)}`);
need(F.kinds[a.kind].items.alive[a.i] === 0, 'gone from the standing trees');
need(D.stumps.length === stumps0 && D.counts.felled === felled0 && D.falls.length === 0, 'no stump and no fall');
need(P.toys.includes(t), 'in the shared props list');
need(P.liftTree(a.x + 0.15, a.z - 0.1, 0.2) === null || P.liftTree(a.x + 0.15, a.z - 0.1, 0.2) !== t, 'a held tree is not lifted twice');

// 2. carry it (the hand moves obj) and see it drawn
const nx = a.x + 4, nz = a.z + 2;
for (let f = 0; f < 30; f++) {
  const u = (f + 1) / 30;
  t.x = a.x + (nx - a.x) * u; t.z = a.z + (nz - a.z) * u; t.y = s.heightAt(t.x, t.z) + 1.2;
  t.obj.position.set(t.x, t.y, t.z);
  run(1);
}
const pm = pool(t).mesh;
need(pm.visible && pm.count === 1, `drawn by its kind's own mesh while carried (count ${pm.count})`);
const M = pm.instanceMatrix.array;
need(Math.abs(M[13] - t.y) < 1e-4 && Math.abs(M[12] - t.x) < 1e-4, 'the drawn tree follows obj');

// 3. plant it
P.release(t, 'plant');
step(0.5);
const g = s.heightAt(t.x, t.z);
need(t.st === 'out', 'set down: out');
need(Math.abs(t.y - (g - t.sink)) < 0.02, `planted on the ground (${(t.y - g).toFixed(3)})`);
const q = t.obj.quaternion, upright = Math.abs(q.x) < 1e-3 && Math.abs(q.z) < 1e-3;
need(upright, 'stands upright');
need(D.counts.felled === felled0 && D.falls.length === 0, 'planting does not tip it');
// it is an obstacle for the machines (contact.js reads toys with discs, not soft)
need(t.discs && !t.soft, 'machines bump into it');

// 4. lift it again from where it stands
const t2 = P.liftTree(t.x + 0.1, t.z, 0.6);
need(t2 === t && t.st === 'held', 'a planted tree can be lifted again');

// 5. thrown down: it goes over where it lands, lies as a log, no stump
const logs0 = D.toys.filter((o) => o.k === 'log').length;
P.release(t, { dx: 1, dz: 0.3 });
need(t.st === 'gone' && D.falls.length === 1, 'thrown: it starts to go over');
step(4);
const logs1 = D.toys.filter((o) => o.k === 'log');
need(logs1.length === logs0 + 1 && D.falls.length === 0, 'and lies as a log');
const lg = logs1[logs1.length - 1];
need(lg && lg.x > t.x, `the log lies the way it was thrown (${lg && (lg.x - t.x).toFixed(2)})`);
need(D.stumps.length === stumps0, 'no stump left by a tree thrown down');

// 6. planted, then dug out from under: over it goes
const b = list[1];
const tb = P.liftTree(b.x, b.z, 0.6);
tb.x = b.x + 0.5; tb.z = b.z; tb.obj.position.set(tb.x, tb.y, tb.z);
P.release(tb);
step(0.3);
need(tb.st === 'out', 'planted (no how given)');
const mo = { v: 0 };
s.cutBelow(tb.x, tb.z, 1.2, s.heightAt(tb.x, tb.z) - 1.4, 1e6, mo);
step(1);
need(tb.st === 'gone', 'dug out from under: it tips');

// 7. a machine pushing into a planted tree tips it
const c = trees().find((o) => Math.hypot(o.x - tb.x, o.z - tb.z) > 4) || list[2];
const tc = P.liftTree(c.x, c.z, 0.6);
const dz = X.fleet.find((m) => m.kind === 'bulldozer') || X.fleet.find((m) => m.kind === 'loader');
const dp = dz.root.position, h = dz.heading || 0;
tc.x = dp.x + Math.sin(h) * 3.2; tc.z = dp.z + Math.cos(h) * 3.2; tc.obj.position.set(tc.x, tc.y, tc.z);
P.release(tc, 'plant');
const fl0 = D.counts.felled;
const V = X.excavator.root.position.constructor;
X.select(dz);
dz.command(new V(dp.x + Math.sin(h) * 8, 0, dp.z + Math.cos(h) * 8));
for (let f = 0; f < 600 && tc.st === 'out'; f++) run(1);
need(tc.st === 'gone' && D.counts.felled > fl0, `a machine pushing into it tips it (${tc.st})`);

// 8. a cactus thrown down is just gone
const cl = trees(['cactus'], 1e9);   // anywhere on the map (flora is the whole map's)
if (cl.length) {
  const tk = P.liftTree(cl[0].x, cl[0].z, 0.6);
  need(tk && tk.kind === 'cactus', `a cactus lifts (${tk && tk.kind})`);
  P.release(tk, 'fall');
  step(4);
  const left = D.toys.filter((o) => o.k === 'log' && Math.hypot(o.x - tk.x, o.z - tk.z) < 4).length;
  need(tk.st === 'gone' && left === 0 && D.falls.length === 0, `a cactus thrown down goes in a puff, no log (${tk.st}, logs ${left}, falls ${D.falls.length})`);
} else console.log('(no cactus in this window)');

// 9. the world as new: every tree back where it grew, no tree toys left
X.preserve.reset ? X.preserve.reset() : (D.reset(), F.revive());
step(0.2);
need(F.kinds[a.kind].items.alive[a.i] === 1 && F.kinds[b.kind].items.alive[b.i] === 1, 'reset: the trees stand where they grew');
need(!D.toys.some((o) => o.k === 'tree'), 'reset: no lifted trees left');

// 10. nothing near: null
need(P.liftTree(a.x + 40, a.z + 40, 0.01) === null, 'nothing there: null');
console.log(`liftTree ${liftMs.toFixed(3)} ms`);
console.log(fails.length ? `FAILED ${fails.length}` : 'OK');
process.exit(fails.length ? 1 : 0);
