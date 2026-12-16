// Row 67 (Lane W part): grains do not pass through the machines. Grains are thrown sideways at a parked machine's body
// and dropped on its roof; then the busy scene (as in row67.mjs) runs and every frame each grain in the air, lying or
// rolling is checked against every machine's body (contact.js's body circles, up to the height grains.js uses), except
// the bed or bucket it is on its way to. Counts grains that went into a body from outside in one step, and the cost.
// node tools/world/harness.mjs tools/world/row67m.mjs [seed] [seconds]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', secs = +(process.argv[3] || 8);
const { X, run } = await boot(`?skip=1&seed=${seed}&grains=hybrid`, { fixedDice: 12345 });
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const { Region } = await import('./src/region.js');
const { feet } = await import('./src/contact.js');
const V = X.excavator.root.position.constructor;
const G = X.particles.grains;
if (process.env.NOFLEET) G.setFleet(null); else if (!G.fleet) G.setFleet(X.fleet);   // (as main.js does; NOFLEET: without, to see the test bite)
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const FLY = 1, ROLL = 2, PILE = 4;

// the bodies as grains.js sees them: [x, z, r, base, top, machine]
function drums() {
  const out = [];
  for (const m of X.fleet) {
    if (!m.root || !m.spec || m.kind === 'crane') continue;
    const f = feet(m), nb = m.nBody || f.length, p = m.root.position, h = m.heading || 0, sn = Math.sin(h), cs = Math.cos(h);
    const hs = m.halfSize || m.spec.halfSize, top = p.y + Math.min(2.0, (hs ? hs.y : 2) * 0.8);
    for (let k = 0; k < nb; k++) { const c = f[k]; out.push([p.x + sn * c[0] + cs * c[2], p.z + cs * c[0] - sn * c[2], c[1], p.y - 0.2, top, m]); }
  }
  return out;
}
// how deep grain i is in body d (0: outside), by its middle
function depth(i, d) {
  const x = G.p[i * 3], y = G.p[i * 3 + 1], z = G.p[i * 3 + 2];
  if (y < d[3] || y > d[4]) return 0;
  return Math.max(0, d[2] - Math.hypot(x - d[0], z - d[1]));
}

// 1. a machine parked in the middle, grains thrown at its side and dropped on its roof
const m0 = X.fleet.find((m) => m.kind === 'truck') || X.fleet.find((m) => m.kind === 'bulldozer');
const D0 = drums().filter((d) => d[5] === m0);
const cx = D0.reduce((a, d) => a + d[0], 0) / D0.length, cz = D0.reduce((a, d) => a + d[1], 0) / D0.length, top = D0[0][4];
const g0 = s.heightAt(cx, cz);
let side = 0, sideIn = 0, roof = 0, roofOn = 0, roofIn = 0;
for (let k = 0; k < 40; k++) {
  const a = k / 40 * 6.283, x = cx + Math.cos(a) * 4, z = cz + Math.sin(a) * 4;
  G.spawn(x, Math.max(g0, m0.root.position.y) + 0.8, z, -Math.cos(a) * 7, 1.2, -Math.sin(a) * 7, 0.15, 0, 0, FLY, -1, null);
}
for (let k = 0; k < 30; k++) G.spawn(cx + (Math.random() - 0.5) * 0.8, top + 2 + Math.random(), cz + (Math.random() - 0.5) * 0.8, 0, -1, 0, 0.15, 0, 0, FLY, -1, null);
for (let f = 0; f < 120; f++) {
  run(1 / 60);
  const D = drums().filter((d) => d[5] === m0);
  for (let i = 0; i <= G.hi; i++) {
    if (!G.st[i]) continue;
    let deep = 0;
    for (const d of D) deep = Math.max(deep, depth(i, d));
    if (deep > 0.1) sideIn++;
    const y = G.p[i * 3 + 1];
    if (f === 40 && y > top - 0.05 && y < top + 0.4 && Math.hypot(G.p[i * 3] - cx, G.p[i * 3 + 2] - cz) < 2) roofOn++;
  }
}
need(sideIn === 0, `grains thrown at a parked ${m0.kind} stay out of its body (grain-frames inside: ${sideIn})`);
need(roofOn >= 5, `grains dropped on its roof land on it (${roofOn} on the roof after 2/3 s)`);
let left = 0;
for (let i = 0; i <= G.hi; i++) if (G.st[i] && G.p[i * 3 + 1] > top - 0.05 && Math.hypot(G.p[i * 3] - cx, G.p[i * 3 + 2] - cz) < 2.5) left++;
need(left <= 3, `and slide off it in 2 s (${left} still up there)`);

// 2. the busy scene: grains that go into a body from outside in one step
const lim = s.size / 2 - 3, ox = s.ox || 0, oz = s.oz || 0;
const clx = (v) => Math.max(ox - lim, Math.min(ox + lim, v)), clz = (v) => Math.max(oz - lim, Math.min(oz + lim, v));
const near = X.fleet.filter((m) => m !== X.crane && Math.abs(m.root.position.x - ox) < lim && Math.abs(m.root.position.z - oz) < lim);
for (const m of near) {
  const p = m.root.position, h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
  const x0 = clx(p.x + fx * 3), z0 = clz(p.z + fz * 3), x1 = clx(p.x + fx * 12), z1 = clz(p.z + fz * 12);
  const reg = new Region(s.size), L = Math.hypot(x1 - x0, z1 - z0) || 1;
  reg.line(x0, z0, x1, z1, 1.2, 0.3);
  reg.stroke = { x: x0, z: z0, base: s.heightAt(x0, z0), dx: (x1 - x0) / L, dz: (z1 - z0) / L };
  X.select(m);
  if (!X.input.areaOrder(m, reg) && m.command) m.command(new V(x1, 0, z1));
}
const tools = ['shovel', 'push', 'water', 'bucket', 'shovel', 'water'];
let ti = 0, ft = 0, pid = 1;
const ev = (x, y) => ({ pointerId: pid, pointerType: 'touch', clientX: x, clientY: y, width: 1, height: 1, button: 0, preventDefault() {} });
const finger = () => {
  const cx = 512 + Math.sin(ti * 1.7) * 220, cy = 400 + Math.cos(ti * 1.3) * 120;
  ft++;
  if (ft === 1) { X.select(tools[ti % tools.length]); pid++; X.input.down(ev(cx, cy)); }
  else if (ft < 70) X.input.move(ev(cx + ft / 70 * 260 * Math.cos(ti), cy + ft / 70 * 140 * Math.sin(ti)));
  else if (ft === 70) X.input.up(ev(cx + 260 * Math.cos(ti), cy + 140 * Math.sin(ti)));
  else if (ft > 80) { ft = 0; ti++; }
};
let was = new Uint8Array(G.st.length), frames = 0, near1 = 0, into = 0, hits0 = G.hits, bodyMs = [];
for (let f = 0; f < secs * 60; f++) {
  finger();
  run(1 / 60);
  const t0 = performance.now(); G.bodies(); bodyMs.push(performance.now() - t0);
  const D = drums(), now = new Uint8Array(G.st.length);
  for (let i = 0; i <= G.hi; i++) {
    const t = G.st[i];
    if (t !== FLY && t !== ROLL && t !== PILE) continue;
    frames++;
    const aim = G.rc[i] >= 0 ? G.recv[G.rc[i]] : null;
    for (const d of D) {
      if (d[5] === aim) continue;
      if (Math.hypot(G.p[i * 3] - d[0], G.p[i * 3 + 2] - d[1]) < d[2] + 1) near1++;
      if (depth(i, d) > 0.15) { now[i] = 1; break; }
    }
    if (now[i] && !was[i] && f > 0) { into++; }
  }
  was = now;
}
bodyMs.sort((a, b) => a - b);
console.log(`busy scene: ${frames} grain-frames, ${near1} near a body, ${G.hits - hits0} stopped by a body; bodies() p95 ${bodyMs[Math.floor(bodyMs.length * 0.95)].toFixed(3)} ms`);
need(frames > 500, `the scene throws grains (${frames} grain-frames)`);
need(into <= frames * 0.001, `grains that went into a machine's body from outside: ${into} (of ${frames} grain-frames)`);
need(bodyMs[Math.floor(bodyMs.length * 0.95)] < 0.15, 'building the bodies takes under 0.15 ms in 95% of frames (desktop)');
console.log(fails.length ? `row67m NOT OK (${fails.length})` : 'row67m OK');
process.exit(fails.length ? 1 : 0);
