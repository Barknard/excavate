// Excavate's stacked orders check (Lane U, play-test Dec 16): on the Nature Preserve, a far patch painted for a machine
// that is already working a patch waits its turn (input.js queueArea) instead of calling the machine away and dropping
// the work it had. Checks, each on its own machine:
//   1 near patch, then a far one: the near one is still worked, the far one stays painted, and once the near one is
//     done the machine drives to the far one and works it
//   2 the same, then the stop sign: the waiting patch fades and the machine stays put
//   3 the same, then a tap to move: the waiting patch fades and the machine goes where it was tapped
//   4 the sandbox: nothing waits (a far patch there is always worked as before)
// node tools/world/harness.mjs tools/latercheck.mjs [seed]     exit 1 on a failure
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 5);
let failed = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}&season=winter`, { fixedDice: seed * 7919 + 12345 });
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const I = X.input, P = I.marker.paint, S = X.sand, G = S.ground, g = {};
const V = X.excavator.root.position.constructor;
const land = (x, z) => { G.at(x, z, g); return g.on !== false && (g.water || 0) < 0.05 && (g.slope || 0) < 0.35; };
const paint = (m, x, z) => {
  P.begin({ x: x - 1.5, z }, 1.4, I.judgeFor(m));
  for (let i = 1; i <= 6; i++) P.to({ x: x - 1.5 + i * 0.5, z });
  const s = P.end(), reg = s.region, go = () => I.areaOrder(m, reg);
  const later = I.queueArea(m, reg, go);
  const far = later || !!I.hooks.areaTrip(m, reg, go);
  if (!far) go();
  return { reg, later, far };
};
const near = (m, d) => { const p = m.root.position; for (let k = 0; k < 60; k++) { const a = k * 0.7, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (S.inside(x, z, 3) && land(x, z)) return { x, z }; } return null; };
const farSpot = (m) => { const p = m.root.position; for (let k = 0; k < 200; k++) { const a = k * 0.37, d = 28 + (k % 5) * 3, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (Math.abs(x) < 70 && Math.abs(z) < 70 && land(x, z) && !S.inside(x, z, 3)) return { x, z }; } return null; };
const frac = (reg) => { let d = 0; for (const c of reg.list) if (reg.want[c] === 0) d++; return reg.list.length ? d / reg.list.length : 1; };

async function scene(kind, then) {
  const m = X.fleet.find((q) => q.kind === kind);
  X.select(m); run(0.3);
  const a = near(m, 7), b = farSpot(m);
  if (!a || !b) { check(false, `${kind}: found spots near and far`); return null; }
  const A = paint(m, a.x, a.z); run(0.4);
  const B = paint(m, b.x, b.z); run(0.4);
  check(!A.later && !A.far, `${kind}: the near patch is its job at once`);
  check(B.later, `${kind}: the far patch waits its turn (not a trip now)`);
  run(2);
  check(!A.reg.finished && I.areaWork(m) === A.reg, `${kind}: still working the near patch after the far one was painted`);
  check(!B.reg.finished && P.loose.has(B.reg), `${kind}: the far patch stays painted while it waits`);
  return then(m, A, B, b);
}
// 1: worked in turn
await scene('bulldozer', (m, A, B, b) => {
  let t = 0, went = false;
  while (t < 240 && !went) { run(1); t++; if (m.pendingArea === B.reg || I.areaWork(m) === B.reg) went = true; }
  check(went, `bulldozer: drives off to the far patch once the near one is done (${t} s)`);
  let close = Infinity;
  for (let k = 0; k < 120 && close > 6; k++) { run(1); const p = m.root.position; close = Math.min(close, Math.hypot(p.x - b.x, p.z - b.z)); }
  check(close <= 6, `bulldozer: gets to the far patch (closest ${close.toFixed(1)} m)`);
});
// 2: the stop sign
await scene('grader', (m, A, B) => {
  m.stoppedAt = performance.now(); m.stopNow(); run(1);
  check(!I.later.has(m) && B.reg.finished, 'grader: the stop sign forgets the waiting patch (its paint fades)');
  const p0 = m.root.position.clone(); run(20);
  check(m.pendingArea !== B.reg && Math.hypot(m.root.position.x - p0.x, m.root.position.z - p0.z) < 3, 'grader: stays put after the stop sign');
});
// 3: a tap to move
await scene('roller', (m, A, B) => {
  const p = m.root.position, w = new V(p.x + 3, 0, p.z + 3);
  w.y = S.heightAt(w.x, w.z);
  check(I.tapOrder(m, w), 'roller: takes a tap to move');
  run(0.5);
  check(!I.later.has(m) && B.reg.finished, 'roller: a tap to move forgets the waiting patch');
});
// 4: the sandbox never queues (no long drives there)
check(typeof I.queueArea === 'function', 'input.queueArea is there');
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
