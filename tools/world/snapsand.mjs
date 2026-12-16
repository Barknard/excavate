// Perf work: save the sandbox's sand mid heavy scene (check.mjs's, one seed) to a file, so one sim step can be timed
// and compared bit for bit on its own (tools/world/benchsand.mjs).
// node tools/world/harness.mjs tools/world/snapsand.mjs [seed] [frames] [out]
import { boot } from './boot.mjs';
import v8 from 'node:v8';
import fs from 'node:fs';
const seed = +(process.argv[2] || 777), frames = +(process.argv[3] || 300), out = process.argv[4] || '/tmp/sand-snap.bin';
const { X, frame } = await boot('?newmachines=1', { fixedDice: seed });
for (let i = 0; i < 120; i++) frame();
const V = X.excavator.root.position.constructor;
if (X.daylight) X.daylight.elapsed = X.daylight.sessionLength - 40;
const { Region } = await import('./src/region.js');
const lim = X.sand.size / 2 - 3, ox = X.sand.ox || 0, oz = X.sand.oz || 0;
const clx = (v) => Math.max(ox - lim, Math.min(ox + lim, v)), clz = (v) => Math.max(oz - lim, Math.min(oz + lim, v));
for (const m of X.fleet) {
  if (m === X.crane) continue;
  const p = m.root.position, h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
  const x0 = clx(p.x + fx * 3), z0 = clz(p.z + fz * 3), x1 = clx(p.x + fx * 12), z1 = clz(p.z + fz * 12);
  const reg = new Region(X.sand.size), L = Math.hypot(x1 - x0, z1 - z0) || 1;
  reg.line(x0, z0, x1, z1, 1.2, 0.3);
  reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: (x1 - x0) / L, dz: (z1 - z0) / L };
  X.select(m);
  if (!X.input.areaOrder(m, reg) && m.command) m.command(new V(x1, 0, z1));
}
const tools = ['shovel', 'push', 'water', 'bucket', 'shovel', 'water'];
let ti = 0, ft = 0, pid = 1;
const ev = (x, y) => ({ pointerId: pid, pointerType: 'touch', clientX: x, clientY: y, width: 1, height: 1, button: 0, preventDefault() {} });
for (let f = 0; f < frames; f++) {
  const cx = 512 + Math.sin(ti * 1.7) * 220, cy = 400 + Math.cos(ti * 1.3) * 120;
  ft++;
  if (ft === 1) { X.select(tools[ti % tools.length]); pid++; X.input.down(ev(cx, cy)); }
  else if (ft < 70) X.input.move(ev(cx + ft / 70 * 260 * Math.cos(ti), cy + ft / 70 * 140 * Math.sin(ti)));
  else if (ft === 70) X.input.up(ev(cx + 260 * Math.cos(ti), cy + 140 * Math.sin(ti)));
  else if (ft > 80) { ft = 0; ti++; }
  frame();
}
const S = X.sand, keep = {};
for (const [k, v] of Object.entries(S)) {
  if (v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' || ArrayBuffer.isView(v)) keep[k] = v;
  else if (Array.isArray(v) && v.every((e) => typeof e === 'number')) keep[k] = v;
}
fs.writeFileSync(out, v8.serialize({ n: S.n, size: S.size, keep }));
console.log(`saved ${Object.keys(keep).length} fields after ${frames} frames to ${out}; waterOn ${S.waterOn}`);
process.exit(0);
