import fs from 'node:fs';
// Performance pass (world lane): check.mjs's heavy scene (sandbox, dusk, every machine on a work area, the crane
// carrying, a finger shovelling, pushing, pouring and tipping) on one seed, then the draw calls a real renderer
// would make, by what makes them (each counted object's own name, or the nearest named parent's), and the frame time.
// node tools/world/harness.mjs tools/world/draws.mjs [seed] [search]
import * as THREE from 'three';
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 12345), search = process.argv[3] || '';
const { X, frame } = await boot(search, { fixedDice: seed });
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
let ti = 0, ft = 0, pid = 1, ct = 0, leg = 0;
const ev = (x, y) => ({ pointerId: pid, pointerType: 'touch', clientX: x, clientY: y, width: 1, height: 1, button: 0, preventDefault() {} });
const tick = () => {
  const c = X.crane;
  if (c && (ct += 1 / 60) >= 5) {
    ct = 0;
    const toys = (X.extras.toys || []).filter((y) => y.st !== 'gone' && y.obj);
    const d = (y) => Math.hypot(y.obj.position.x - c.root.position.x, y.obj.position.z - c.root.position.z);
    if (leg++ % 2 === 0 && toys.length) c.command(toys.sort((a, b) => d(a) - d(b))[0].obj.position.clone());
    else c.command(new V(c.root.position.x + Math.sin(leg) * 6, 0, c.root.position.z + Math.cos(leg) * 6));
  }
  const cx = 512 + Math.sin(ti * 1.7) * 220, cy = 400 + Math.cos(ti * 1.3) * 120;
  ft++;
  if (ft === 1) { X.select(tools[ti % tools.length]); pid++; X.input.down(ev(cx, cy)); }
  else if (ft < 70) X.input.move(ev(cx + ft / 70 * 260 * Math.cos(ti), cy + ft / 70 * 140 * Math.sin(ti)));
  else if (ft === 70) X.input.up(ev(cx + 260 * Math.cos(ti), cy + 140 * Math.sin(ti)));
  else if (ft > 80) { ft = 0; ti++; }
  frame();
};
for (let i = 0; i < 120; i++) tick();
// TIME: honest ms per call of the world's busy methods (wrapped on the instances, so inlining does not hide them)
const acc = new Map();
const per = new Map();
const wrap = (obj, name, label) => { const f = obj && obj[name]; if (typeof f !== 'function') return; obj[name] = function (...a) { const t0 = process.hrtime.bigint(); const r = f.apply(this, a); const ms = Number(process.hrtime.bigint() - t0) / 1e6; acc.set(label, (acc.get(label) || 0) + ms); if (timing) { if (!per.has(label)) per.set(label, []); per.get(label).push(ms); } return r; }; };
let timing = false;
if (process.env.TIME) {
  const S = X.sand; for (const k of ['step', 'stepWater', 'settle', 'stepMoisture', 'seep', 'stepRiver', 'stepSprings', 'cutBelow', 'addMound', 'sample', 'heightAt', 'drawnAt']) wrap(S, k, 'sand.' + k);
  wrap(X.terrain, 'update', 'terrain.update');
  for (const k of ['update', 'updatePoints']) wrap(X.particles, k, 'particles.' + k);
  if (X.particles.grains) wrap(X.particles.grains, 'update', 'grains.update');
  for (const k of ['update']) { wrap(X.extras, k, 'extras.' + k); wrap(X.crew, k, 'crew.' + k); wrap(X.daylight, k, 'daylight.' + k); wrap(X.ambience, k, 'ambience.' + k); wrap(X.weather, k, 'weather.' + k); }
  for (const m of X.fleet) wrap(m, 'update', 'machines.update');
}
const wst = [];
// SSTAT: how many blocks settle looks at each frame, and how many of those slid more than a creep
const sst = [];
if (process.env.SSTAT) { const S = X.sand, nb = S.nb, f0 = S.settle.bind(S); S.settle = () => { let a = 0; for (let b = 0; b < nb * nb; b++) if (S.awake[b]) a++; const t0 = process.hrtime.bigint(); const r = f0(); const ms = Number(process.hrtime.bigint() - t0) / 1e6; let a2 = 0; for (let b = 0; b < nb * nb; b++) if (S.awake[b]) a2++; sst.push([a, a2, ms]); return r; }; }
process.on('exit', () => { if (sst.length) { const q = sst.slice(-360), m = (k) => q.reduce((t, v) => t + v[k], 0) / q.length; console.log(`settle: ${m(0).toFixed(1)} blocks looked at a frame (of ${X.sand.nb ** 2}), ${m(1).toFixed(1)} awake after, ${m(2).toFixed(3)} ms`); } });
const wcall = [];
if (process.env.WSTAT) { const S = X.sand, nb = S.nb, f0 = S.stepWater.bind(S); S.stepWater = (dt) => { const sp = Math.sqrt(100 * Math.min(S.maxD, 0.25)) + S.maxU, ns = Math.max(1, Math.min(4, Math.ceil(sp * dt / (S.dx * 0.6)))); const t0 = process.hrtime.bigint(); f0(dt); const ms = Number(process.hrtime.bigint() - t0) / 1e6; let rr = 0; for (let b = 0; b < nb * nb; b++) rr += S.prevR[b]; wcall.push([ms, ns, rr, S.frame & 1, S.frame]); if (process.env.WMARK) console.log(`FRAME ${S.frame} ${ms.toFixed(1)}`); let r = 0, wet = 0, wk = 0, L = 0; for (let b = 0; b < nb * nb; b++) { if (S.prevR[b]) r++; if (S.wetBlock[b]) wet++; if (S.wake[b]) wk++; } wst.push([r, wet, wk, S.maxD, S.maxU]); }; }
const tst = [];
if (process.env.WSTAT) { const T = X.terrain, S = X.sand, nb = S.nb, u0 = T.update.bind(T); T.update = (f) => { let d = 0, wd = 0; for (let b = 0; b < nb * nb; b++) { if (S.dirty[b]) d++; if (S.wdirty && S.wdirty[b]) wd++; } tst.push([d, wd]); return u0(f); }; }
let sess = null;
if (process.env.PROF) { const { Session } = await import('node:inspector/promises'); sess = new Session(); sess.connect(); await sess.post('Profiler.enable'); await sess.post('Profiler.setSamplingInterval', { interval: 200 }); await sess.post('Profiler.start'); }
timing = true; acc.clear();
let worst = 0; const c0 = process.cpuUsage();
for (let i = 0; i < 360; i++) { const f0 = process.cpuUsage(); tick(); const f = process.cpuUsage(f0); worst = Math.max(worst, (f.user + f.system) / 1000); }
const cu = process.cpuUsage(c0); timing = false;
const accT = new Map(acc);
if (sess) { const { profile } = await sess.post('Profiler.stop'); (await import('node:fs')).writeFileSync(process.env.PROF, JSON.stringify(profile)); }
if (wcall.length && process.env.WDUMP) fs.writeFileSync(process.env.WDUMP, wcall.map((e) => e.join(' ')).join('\n'));
if (wcall.length) { const by = {}; for (const [ms, ns, rr] of wcall) { const k = 'nsub ' + ns; (by[k] = by[k] || []).push([ms, rr]); } for (const [k, v] of Object.entries(by)) { const ms = v.map((e) => e[0]).sort((a, b) => a - b); console.log(`  ${k}: ${v.length} calls, median ${ms[ms.length >> 1].toFixed(3)} ms, mean ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(3)}, region ${(v.reduce((a, e) => a + e[1], 0) / v.length).toFixed(0)} blocks`); } }
if (wst.length) { const avg = (k) => (wst.reduce((t, s) => t + s[k], 0) / wst.length).toFixed(2); console.log(`water steps ${wst.length}: region ${avg(0)} blocks, wet ${avg(1)}, moving ${avg(2)}, maxD ${avg(3)}, maxU ${avg(4)}`); }
if (tst.length) { const avg = (k) => (tst.reduce((t, s) => t + s[k], 0) / tst.length).toFixed(1); console.log(`terrain redraws ${tst.length}: sand blocks ${avg(0)} a frame, water-only blocks ${avg(1)}`); }
if (acc.size) { const tot = [...acc].filter(([k]) => !/sand\.(stepWater|settle|stepMoisture|seep|stepRiver|stepSprings)$/.test(k)); for (const [k, v] of [...accT].sort((a, b) => b[1] - a[1])) { const a = (per.get(k) || []).sort((x, y) => x - y), pc = (f) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(3) : '-'; console.log(`  ${(v / 360).toFixed(3).padStart(7)} ms a frame  ${k}   (${a.length} calls: median ${pc(0.5)}, 90% ${pc(0.9)}, max ${pc(1)})`); } }
{ const S = X.sand; let hh = 0; for (const a of [S.h, S.w, S.m, S.sed, S.ux, S.uz, S.vx, S.vz, S.mat, S.pack]) { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) hh = (Math.imul(hh, 31) + u[i]) | 0; } console.log(`sand hash after the timed frames ${hh}`); }
{ const T = X.terrain; let hh = 0; for (const at of [T.pos, T.nrm, T.col, T.gmat, T.gmat2, T.wpos, T.wdep, T.wflow, T.widx]) { if (!at) continue; const a = at.array; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) hh = (Math.imul(hh, 31) + u[i]) | 0; } console.log(`terrain hash after the timed frames ${hh} (water draws ${T.water ? T.water.geometry.drawRange.count : "none"})`); }
// DEBT=1: the slides settle left undone. Wake every block, let settle run until it rests, and say how much moved and
// how many blocks had anything to do (a settle that skips blocks it should look at leaves this higher).
if (process.env.DEBT) {
  const S = X.sand, h0 = S.h.slice();
  for (let r = 0; r < 120; r++) { S.awake.fill(1); S.settle(); }
  let sum = 0, cells = 0; const bl = new Set();
  for (let k = 0; k < S.h.length; k++) { const d = Math.abs(S.h[k] - h0[k]); if (d > 1e-3) { sum += d; cells++; bl.add(((k / S.n / 16) | 0) * S.nb + ((k % S.n) / 16 | 0)); } }
  console.log(`settle debt: ${sum.toFixed(3)} height moved, ${cells} cells over 1 mm, in ${bl.size} blocks`);
}
console.log(`seed ${seed}: heavy ${((cu.user + cu.system) / 1000 / 360).toFixed(2)} ms a frame, worst ${worst.toFixed(0)} ms`);

// the draw calls: hook the renderer the game made, count as check.mjs's stand-in does, by owner
const R = X.renderer || X.playlog?.renderer;
let scene = X.excavator.root; while (scene.parent) scene = scene.parent;
let cam = null, counting = false; const r0 = R.render.bind(R); R.render = (s, c) => { s.onBeforeRender?.(R, s, c, null); if (s === scene) { cam = c; if (counting) { s.updateMatrixWorld(); count(); } } return r0(s, c); };   // as check.mjs's stand-in renderer does
tick(); if (!cam) { console.log('no camera seen'); process.exit(1); }
const fr = new THREE.Frustum(), pv = new THREE.Matrix4();
const by = new Map(), tby = new Map();
let calls = 0, tris = 0;
const DETAIL = process.env.DETAIL;
// who made each object: walk the game's own objects (X.*, two levels down) and tag every Object3D they hold
const tag = new Map(); const seenObj = new Set();
const look = (v, path, d) => {
  if (!v || typeof v !== 'object' || seenObj.has(v) || d > 3) return; seenObj.add(v);
  if (v.isObject3D) { if (!tag.has(v)) tag.set(v, path); return; }
  if (Array.isArray(v)) { if (v.length < 64) v.forEach((e, i) => look(e, path, d + 1)); return; }
  if (v instanceof Map || ArrayBuffer.isView(v)) return;
  if (v.root && v.root.isObject3D && v.kind && d > 1) return;
  for (const k of Object.keys(v)) { if (k === 'parent' || k === 'children') continue; try { look(v[k], d <= 1 ? (path ? path + '.' + k : k) : path, d + 1); } catch {} }
};
for (const k of Object.keys(X)) if (!['fleet', 'scene', 'renderer', 'camera'].includes(k) && !(X[k] && X[k].root && X[k].kind)) look(X[k], k, 1);
for (const m of X.fleet) tag.set(m.root, 'machine:' + m.kind);
const madeBy = (o) => { for (let q = o; q; q = q.parent) if (tag.has(q)) return tag.get(q); return '?'; };
const owner = (o) => { let n = o; while (n && !n.name) n = n.parent; let top = o; while (top.parent && top.parent !== scene) top = top.parent;
  let k = `${madeBy(o)}  ${top.name || top.type}/${n ? n.name.replace(/[-:]?\d+$/, '') : o.type}`;
  if (DETAIL && k.startsWith(DETAIL)) { const g = o.geometry, mat = Array.isArray(o.material) ? o.material[0] : o.material; k += ` [${o.type} ${g.type} v${g.attributes.position?.count} ${mat?.type}${mat?.name ? ' ' + mat.name : ''}${mat?.map ? ' map' : ''} col${mat?.color ? mat.color.getHexString() : ''} depth${top === o ? 0 : (() => { let d = 0, q = o; while (q.parent !== scene) { d++; q = q.parent; } return d; })()}]`; }
  return k; };
const count = () => {
  by.clear(); tby.clear(); calls = 0; tris = 0;
  scene.updateMatrixWorld(); cam.updateMatrixWorld();
  pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pv);
  const walk = (o) => {
    if (!o.visible) return;
    if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.geometry && (o.frustumCulled === false || o.isInstancedMesh || fr.intersectsObject(o))) {
      const g = o.geometry, n = Array.isArray(o.material) ? Math.max(1, g.groups.length) : 1;
      const tr = o.isMesh ? Math.min(g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0), g.drawRange.count) / 3 * (o.isInstancedMesh ? o.count : 1) : 0;
      const k = owner(o);
      by.set(k, (by.get(k) || 0) + n); tby.set(k, (tby.get(k) || 0) + tr);
      calls += n; tris += tr;
    }
    for (const c of o.children) walk(c);
  };
  walk(scene);
};
let best = null;
counting = true;
for (let i = 0; i < 30; i++) { tick(); if (!best || calls > best.calls) best = { calls, tris, by: new Map(by), tby: new Map(tby) }; }
console.log(`draw calls ${best.calls} (worst of 30 frames), triangles ${Math.round(best.tris / 1000)}k`);
const tops = new Map();
for (const [k, v] of best.by) { const t = k.split('  ')[0].replace(/^machine:.*/, 'machines'); tops.set(t, (tops.get(t) || 0) + v); }
console.log('by maker:');
for (const [k, v] of [...tops].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(4)}  ${k}`);
console.log('by owner (calls, k triangles):');
for (const [k, v] of [...best.by].sort((a, b) => b[1] - a[1]).slice(0, +(process.env.TOP || 60))) console.log(`  ${String(v).padStart(4)}  ${String(Math.round(best.tby.get(k) / 1000)).padStart(5)}k  ${k}`);
process.exit(0);
