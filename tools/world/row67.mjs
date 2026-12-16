// Row 67 (Lane W part): ground clipping of flying and rolling grains and of the falling specks and drops. A busy
// scene as in check.mjs heavy (every machine on a work area, a finger shovelling, pushing, pouring water and tipping
// the bucket) runs for a while, and every frame each grain still in the air or rolling and each falling speck is
// held against the ground as it is drawn (the window mesh's own triangles, and the far ground outside the window in
// the preserve). Counts how often, and how deep, anything shows under the ground.
// node tools/world/harness.mjs tools/world/row67.mjs [sandbox|preserve] [seed] [seconds]
import { boot } from './boot.mjs';
const mode = process.argv[2] || 'sandbox', seed = process.argv[3] || '7', secs = +(process.argv[4] || 8);
const { X, run } = await boot(mode === 'preserve' ? `?preserve=1&skip=1&seed=${seed}` : `?skip=1&seed=${seed}`, { fixedDice: 12345 });
const s = X.sand, n = s.n;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const { Region } = await import('./src/region.js');
const V = X.excavator.root.position.constructor;
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

// the ground as the window mesh draws it: per cell quad (a b / c d), triangles a-c-b and b-c-d
function drawn(x, z, water) {
  if (!s.inside(x, z, 0)) {
    const st = s.ground && s.ground.store;
    return st ? st.heightAt(x, z) + (water ? st.waterAt(x, z) : 0) : null;
  }
  const [ci, cj] = s.toCell(x, z);
  const i = Math.max(0, Math.min(n - 2, Math.floor(ci))), j = Math.max(0, Math.min(n - 2, Math.floor(cj)));
  const fx = ci - i, fz = cj - j, a = j * n + i, b = a + 1, c = a + n, d = c + 1;
  const H = (k) => s.h[k] + (water && s.w[k] > 0.004 ? s.w[k] : 0);
  return fx + fz <= 1 ? H(a) + (H(b) - H(a)) * fx + (H(c) - H(a)) * fz : H(d) + (H(c) - H(d)) * (1 - fx) + (H(b) - H(d)) * (1 - fz);
}

// the busy scene (from check.mjs heavy), kept to the middle of the sim window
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

const P = X.particles, G = P.grains;
const GRAIN = 1, DROP = 4, DROPLET = 7, SETTLE = 5, FLY = 1, ROLL = 2;
const st = { fly: 0, roll: 0, pts: 0, settle: 0, flyHalf: 0, rollHalf: 0, ptsUnder: 0, settleUnder: 0, worstFly: 0, worstRoll: 0, worstPt: 0, out: 0, outUnder: 0, wall: 0 };
let lastX = new Float32Array(G.p.length);
for (let f = 0; f < secs * 60; f++) {
  finger();
  run(1 / 60);
  for (let i = 0; i <= G.hi; i++) {
    const t = G.st[i];
    if (t !== FLY && t !== ROLL) continue;
    const x = G.p[i * 3], y = G.p[i * 3 + 1], z = G.p[i * 3 + 2], r = G.r[i];
    const g = drawn(x, z, false);
    if (g === null) continue;
    // how much of the lump (0.85 r below its middle) is under the ground there, as a share of its height
    const e = 0.15;
    const gx = (drawn(x + e, z, false) - drawn(x - e, z, false)) / (2 * e), gz = (drawn(x, z + e, false) - drawn(x, z - e, false)) / (2 * e);
    const cos = 1 / Math.sqrt(1 + gx * gx + gz * gz);
    const sunk = Math.max(0, ((g - y) * cos + 0.85 * r) / (1.7 * r));
    if (!s.inside(x, z, 0)) { st.out++; if (sunk > 0.5) st.outUnder++; }
    if (t === FLY) { st.fly++; if (sunk > 0.5) st.flyHalf++; st.worstFly = Math.max(st.worstFly, sunk); }
    else { st.roll++; if (sunk > 0.5) st.rollHalf++; st.worstRoll = Math.max(st.worstRoll, sunk); }
    // stopped dead in mid-air at the window's edge (the sandbox walls)
    if (t === FLY && Math.abs(Math.abs(x - ox) - (s.size / 2 - 0.05)) < 0.06) st.wall++;
  }
  for (let i = 0; i <= P.hi; i++) {
    const k = P.kind[i];
    if (k !== GRAIN && k !== DROP && k !== DROPLET && k !== SETTLE) continue;
    const x = P.pos[i * 3], y = P.pos[i * 3 + 1], z = P.pos[i * 3 + 2];
    const g = drawn(x, z, true);
    if (g === null) continue;
    const under = g - y;
    if (k === SETTLE) { st.settle++; if (under > 0.01) st.settleUnder++; }
    else { st.pts++; if (under > 0.01) st.ptsUnder++; st.worstPt = Math.max(st.worstPt, under); }
  }
}
const pc = (a, b) => (b ? (100 * a / b).toFixed(2) : '0.00') + '%';
console.log(`${mode}: grain-frames flying ${st.fly}, rolling ${st.roll}; specks ${st.pts}, settling ${st.settle}; outside the window ${st.out}`);
need(st.fly > 200 && st.pts > 200, `the scene throws grains and specks (${st.fly} grain-frames, ${st.pts} speck-frames)`);
need(st.flyHalf <= st.fly * 0.005, `flying grains more than half under the ground: ${pc(st.flyHalf, st.fly)} (worst ${(st.worstFly * 100).toFixed(0)}% under)`);
need(st.rollHalf <= st.roll * 0.005, `rolling grains more than half under the ground: ${pc(st.rollHalf, st.roll)} (worst ${(st.worstRoll * 100).toFixed(0)}% under)`);
need(st.ptsUnder <= st.pts * 0.005, `falling specks and drops under the ground: ${pc(st.ptsUnder, st.pts)} (worst ${st.worstPt.toFixed(3)} deep)`);
need(st.settleUnder <= st.settle * 0.005, `settling specks under the ground: ${pc(st.settleUnder, st.settle)}`);
need(st.outUnder === 0, `grains outside the window under the far ground: ${st.outUnder} of ${st.out}`);
console.log(`     grains stopped at the window's edge in mid-air: ${st.wall} grain-frames`);
console.log(fails.length ? `row67 NOT OK (${fails.length})` : 'row67 OK');
process.exit(fails.length ? 1 : 0);
