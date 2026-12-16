// Row 67 (Lane W part), the hybrid (?grains=hybrid): buckets and blades take the loose grains lying on the ground.
// A cut (sim.js cutBelow, what every bucket uses) through lying grains takes them with it and keeps every bit of sand;
// a blade (sim.js bladePush, the dozer and the loader's low bucket) pushes the lying grains in its way ahead of it.
// Then a dozer and a loader work in the busy scene and the counts are shown.
// node tools/world/harness.mjs tools/world/row67s.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?skip=1&seed=${seed}&grains=hybrid`, { fixedDice: 12345 });
const s = X.sand, G = X.particles.grains;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const PILE = 4;
const sum = () => { let t = 0; for (let k = 0; k < s.h.length; k++) t += s.h[k]; return t; };
const lying = () => { let n = 0, v = 0; for (let i = 0; i <= G.hi; i++) if (G.st[i] === PILE) { n++; v += G.vol[i]; } return [n, v]; };
need(G.hybrid, 'the hybrid is on');
if (process.env.NOHOOK) { s.grainCut = null; s.grainPush = null; }   // (to see the test bite)
// a clear flat spot near the middle, away from the machines
const ox = s.ox || 0, oz = s.oz || 0;
let x0 = ox + 6, z0 = oz + 6;
for (const m of X.fleet) { const p = m.root.position; if (Math.hypot(p.x - x0, p.z - z0) < 4) { x0 = ox - 6; z0 = oz - 6; } }
const lay = (cx, cz, n, sp) => {
  for (let k = 0; k < n; k++) {
    const x = cx + (Math.random() - 0.5) * sp, z = cz + (Math.random() - 0.5) * sp;
    G.spawn(x, s.drawnAt(x, z) + 0.08, z, 0, 0, 0, 0.15, 0.02, 0.2, PILE, -1, null);
  }
  G.update(0);   // (their bounds and count)
};
// 1. a cut through lying grains
lay(x0, z0, 20, 0.6);
const [n1, v1] = lying();
const h0 = sum(), g0 = s.heightAt(x0, z0);
const got = s.cutBelow(x0, z0, 0.6, g0 - 0.05, 1e9, { v: 0 });
const [n2, v2] = lying();
need(n1 >= 15 && n2 === 0, `a cut through ${n1} lying grains takes them all (${n2} left lying)`);
need(Math.abs(sum() + got - (h0 + v1 - v2)) < 1e-3 * (got + v1), `no sand lost or made: ground + cut ${(sum() + got).toFixed(4)} vs ground + grains before ${(h0 + v1).toFixed(4)}`);
// a cut that stays under them (not as high as they lie) leaves grains above cutY? (cutY above them: they stay)
lay(x0 + 2, z0, 10, 0.4);
const [n3] = lying();
s.cutBelow(x0 + 2, z0, 0.5, s.heightAt(x0 + 2, z0) + 0.5, 1e9, { v: 0 });
need(lying()[0] === n3, 'a cut that passes above the grains leaves them lying');
// a cut far away costs nothing and takes nothing
s.cutBelow(x0 - 8, z0 - 8, 0.5, -10, 1e9, { v: 0 });
need(lying()[0] === n3, 'a cut far away leaves them lying');
// 2. a blade pushing through lying grains: they end up in front of the edge. (Grains lying still melt in about a tenth
// of a second, so they are laid just ahead of the blade every few frames, as a pour landing in its way would be.)
for (let i = 0; i <= G.hi; i++) if (G.st[i]) { G.vol[i] = 0; G.kill(i); }
const st = {}, fx = 0, fz = 1, gy = s.heightAt(x0, z0) - 0.02;
s.bladePush(st, x0, z0 - 1, fx, fz, 0.8, gy, 0.6);
let behind = 0, laid = 0;
for (let f = 1; f <= 30; f++) {
  const cz = z0 - 1 + f * 0.05;
  if (f % 5 === 1) { lay(x0, cz + 0.06, 8, 0.1); laid += 8; }
  s.bladePush(st, x0, cz, fx, fz, 0.8, gy, 0.6);
  G.update(1 / 60);
  for (let i = 0; i <= G.hi; i++) if (G.st[i] === PILE && Math.abs(G.p[i * 3] - x0) < 0.8) {
    const a = G.p[i * 3 + 2] - cz;
    if (a < -0.1 && a > -0.7) behind++;
  }
}
need(G.pushed >= laid, `the blade pushed the ${laid} grains laid in its way (${G.pushed} pushes)`);
need(behind === 0, `no lying grain left between the blade and the tracks (${behind} grain-frames)`);
// 3. the busy scene with the hybrid: dozers and loaders at work
const { Region } = await import('./src/region.js');
const V = X.excavator.root.position.constructor;
const lim = s.size / 2 - 3;
const clx = (v) => Math.max(ox - lim, Math.min(ox + lim, v)), clz = (v) => Math.max(oz - lim, Math.min(oz + lim, v));
for (const m of X.fleet) {
  if (m === X.crane || Math.abs(m.root.position.x - ox) > lim || Math.abs(m.root.position.z - oz) > lim) continue;
  const p = m.root.position, h = m.heading || 0, ux = Math.sin(h), uz = Math.cos(h);
  const ax = clx(p.x + ux * 3), az = clz(p.z + uz * 3), bx = clx(p.x + ux * 12), bz = clz(p.z + uz * 12);
  const reg = new Region(s.size), L = Math.hypot(bx - ax, bz - az) || 1;
  reg.line(ax, az, bx, bz, 1.2, 0.3);
  reg.stroke = { x: ax, z: az, base: s.heightAt(ax, az), dx: (bx - ax) / L, dz: (bz - az) / L };
  X.select(m);
  if (!X.input.areaOrder(m, reg) && m.command) m.command(new V(bx, 0, bz));
}
const sc0 = G.scooped, pu0 = G.pushed;
const t0 = performance.now();
for (let f = 0; f < 600; f++) run(1 / 60);
console.log(`     busy scene 10 s: ${G.scooped - sc0} grains scooped, ${G.pushed - pu0} pushes (${(performance.now() - t0).toFixed(0)} ms)`);
console.log(fails.length ? `row67s NOT OK (${fails.length})` : 'row67s OK');
process.exit(fails.length ? 1 : 0);
