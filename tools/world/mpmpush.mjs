// Row 67, method 7 (?grains=mpm): the driven machine's blade or bucket pushing sand points, in the real game.
// Usage: node tools/world/mpmpush.mjs [kind=bulldozer] [--secs 15] [--seed 12345]   (MPM_OFF=1: the same run, flag off)
//   boots the game in Node (as tools/check.mjs does), drives `kind` (selected, as a child's finger would) along a 12 m
//   work strip ahead of it, and prints: the whole frame's CPU time, the points' step time, points alive (mean, most),
//   points made from the blade's cut, how high the heap stood against the blade, and the sand kept.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath, pathToFileURL } from 'url';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const KIND = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) || 'bulldozer';
const SECS = +flag('--secs', 15), SEED = +flag('--seed', 12345);
// the browser stand-ins, as check.mjs's children use them (read from it, so the two stay the same); the flag on
const CHK = fs.readFileSync(path.join(GAME, 'tools/check.mjs'), 'utf8');
const PRE = CHK.slice(CHK.indexOf('const ctx2d = new Proxy'), CHK.indexOf('// the heavy stage boots its own sandbox'))
  .replace("search: '?newmachines=1'", "search: '?newmachines=1" + (process.env.MPM_OFF ? '' : '&grains=mpm') + "'");
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-mpmpush-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
const T = JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href);
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${T};
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.info = { render: { calls: 0, triangles: 0 } }; } setPixelRatio() {} getPixelRatio() { return 1; } setSize() {}
  render(scene, camera) { scene.onBeforeRender?.(this, scene, camera, null); scene.updateMatrixWorld(); } }\n`);
fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
const BODY = `
let seed = ${SEED}; Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
await import('./src/main.js');
const X = globalThis.excavate;
let t = 0; const tick = () => { t += 1000 / 60; globalThis.__t = t; raf(t); };
for (let i = 0; i < 120; i++) tick();
const m = X.fleet.find((q) => q.kind === ${JSON.stringify(KIND)});
if (!m) { console.log(JSON.stringify({ err: 'no ${KIND}' })); process.exit(0); }
const { Region } = await import('./src/region.js');
const V = m.root.position.constructor, p = m.root.position.clone(), h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
const lim = X.sand.size / 2 - 3, ox = X.sand.ox || 0, oz = X.sand.oz || 0;
const cl = (v, o) => Math.max(o - lim, Math.min(o + lim, v));
const x0 = cl(p.x + fx * 3, ox), z0 = cl(p.z + fz * 3, oz), x1 = cl(p.x + fx * 15, ox), z1 = cl(p.z + fz * 15, oz);
const reg = new Region(X.sand.size), L = Math.hypot(x1 - x0, z1 - z0) || 1;
reg.line(x0, z0, x1, z1, 1.2, 0.3);
reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0) - ${+flag("--deep", 0)}, dx: (x1 - x0) / L, dz: (z1 - z0) / L };
X.select(m);
if (!X.input.areaOrder(m, reg) && m.command) m.command(new V(x1, 0, z1));
const G = X.particles.grains, M = G.mpm;
const mass = () => X.sand.totalSand() + G.inFlight() + X.fleet.reduce((s, q) => s + (q.load || 0), 0);
const m0 = mass();
const st = { cpu: 0, frames: 0, maxN: 0, sumN: 0 };
if (M) { const f = M.step.bind(M); M.step = (dt, b) => { const a = process.cpuUsage(); const r = f(dt, b); const c = process.cpuUsage(a); st.cpu += (c.user + c.system) / 1000; st.frames++; st.maxN = Math.max(st.maxN, M.n); st.sumN += M.n; return r; }; }
let face = 0, worst = 0, busyN = 0, busyCpu = 0, path = 0, maxLoad = 0, lx = m.root.position.x, lz = m.root.position.z; const c0 = process.cpuUsage(), N = ${SECS} * 60;
for (let i = 0; i < N; i++) { const a = process.cpuUsage(); tick(); const c = process.cpuUsage(a), ms = (c.user + c.system) / 1000; worst = Math.max(worst, ms); if (M && M.n > 20) { busyN++; busyCpu += ms; } face = Math.max(face, m.berm || 0); path += Math.hypot(m.root.position.x - lx, m.root.position.z - lz); lx = m.root.position.x; lz = m.root.position.z; maxLoad = Math.max(maxLoad, m.load || 0); }
const cu = process.cpuUsage(c0);
console.log(JSON.stringify({ kind: m.kind, selected: !!m.selected, frameMs: +((cu.user + cu.system) / 1000 / N).toFixed(2), worstMs: Math.round(worst),
  frameMsWithPoints: busyN ? +(busyCpu / busyN).toFixed(2) : null, mpmMs: M ? +(st.cpu / Math.max(1, st.frames)).toFixed(3) : null,
  maxPoints: st.maxN, meanPoints: +(st.sumN / Math.max(1, st.frames)).toFixed(1), fromBlade: M ? M.pushed : 0, tools: M ? M.tools.length : 0,
  heapFace: +face.toFixed(2), drift: +(mass() - m0).toFixed(3), path: +path.toFixed(1), maxLoad: +maxLoad.toFixed(2), moved: +Math.hypot(m.root.position.x - p.x, m.root.position.z - p.z).toFixed(1) }));
if (process.env.SKINOUT && M) { const g = M.skin.geometry, n = g.drawRange.count, ix = Array.from(g.index.array.slice(0, n)), pa = Array.from(g.attributes.position.array), ca = Array.from(g.attributes.color.array);
  const pts = []; for (let i = 0; i < M.n; i++) pts.push([M.x[i * 3], M.x[i * 3 + 1], M.x[i * 3 + 2], M.inSkin[i]]);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of ix) { x0 = Math.min(x0, pa[q * 3]); x1 = Math.max(x1, pa[q * 3]); z0 = Math.min(z0, pa[q * 3 + 2]); z1 = Math.max(z1, pa[q * 3 + 2]); }
  const gr = []; for (let z = z0 - 1; z <= z1 + 1; z += 0.1) { const row = []; for (let x = x0 - 1; x <= x1 + 1; x += 0.1) row.push(X.sand.heightAt(x, z)); gr.push(row); }
  (await import("fs")).writeFileSync(process.env.SKINOUT, JSON.stringify({ ix, pa, ca, pts, ground: { x0: x0 - 1, z0: z0 - 1, d: 0.1, h: gr } })); }
if (process.env.DUMP && M) { const t0 = M.tools[0], w = t0 && Array.from(t0.w, (v) => +v.toFixed(2)); const ys = []; for (let i = 0; i < M.n; i++) ys.push(+(M.x[i * 3 + 1] - X.sand.heightAt(M.x[i * 3], M.x[i * 3 + 2])).toFixed(2)); ys.sort((a, b) => b - a);
  const sp = []; for (let i = 0; i < M.n; i++) sp.push(Math.hypot(M.v[i * 3], M.v[i * 3 + 1], M.v[i * 3 + 2])); sp.sort((a, b) => b - a);
  console.log(JSON.stringify({ blade: w, n: M.n, aboveGround: ys.slice(0, 12), median: ys[ys.length >> 1], topSpeeds: sp.slice(0, 5).map((v) => +v.toFixed(2)), cutY: m.dozer && m.dozer.cut, state: m.state || m.mode }));
  const g = M.skin.geometry, ix = g.index.array, pa = g.attributes.position.array, na = g.attributes.normal.array, used = new Set(); for (let i = 0; i < g.drawRange.count; i++) used.add(ix[i]);
  let up = 0, minN = 1, bad = 0; for (const q of used) { const y = pa[q * 3 + 1], gy = X.sand.heightAt(pa[q * 3], pa[q * 3 + 2]); up = Math.max(up, y - gy); minN = Math.min(minN, na[q * 3 + 1]); if (!Number.isFinite(y)) bad++; }
  console.log(JSON.stringify({ skin: M.skin.visible, tris: g.drawRange.count / 3, verts: used.size, tallest: +up.toFixed(2), steepestNormalY: +minN.toFixed(2), nan: bad, packedPoints: M.inSkin ? M.inSkin.reduce((a, b, i) => a + (i < M.n ? b : 0), 0) : 0, points: M.n })); }
process.exit(0);
`;
fs.writeFileSync(path.join(RUN, 'run.mjs'), PRE + BODY);
const r = spawnSync(process.execPath, ['run.mjs'], { cwd: RUN, encoding: 'utf8', maxBuffer: 1 << 26 });
const line = (r.stdout || '').trim().split('\n').slice(-3).join('\n');
console.log(line && line.startsWith('{') ? line : (r.stderr || r.stdout || '').slice(-3000));
fs.rmSync(RUN, { recursive: true, force: true });
