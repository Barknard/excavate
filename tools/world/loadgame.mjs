// Row 78 (lane W): truck loads in the real game. Boots the game in Node (as tools/check.mjs does), sends an excavator
// to dig a strip (it calls trucks, fills them and they haul it away), and each time a truck tips its bed it records
// the heap in the bed: amount, peak, where the peak stands, colours. Prints one line a load, then whether they differ.
// Usage: node tools/world/loadgame.mjs [--kind excavator|backhoe|wheelloader|skidsteer] [--secs 240] [--seed 12345]   (MPM=1: with ?grains=mpm; HEAPOUT=file: heights)
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath, pathToFileURL } from 'url';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const KIND = flag('--kind', 'excavator');
const SECS = +flag('--secs', 240), SEED = +flag('--seed', 12345);
// the browser stand-ins, as check.mjs's children use them (read from it, so the two stay the same); the flag on
const CHK = fs.readFileSync(path.join(GAME, 'tools/check.mjs'), 'utf8');
const PRE = CHK.slice(CHK.indexOf('const ctx2d = new Proxy'), CHK.indexOf('// the heavy stage boots its own sandbox'))
  .replace("search: '?newmachines=1'", "search: '?newmachines=1" + (process.env.MPM ? '&grains=mpm' : '') + "'");
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-loadgame-'));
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
const p = m.root.position.clone(), h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
const lim = X.sand.size / 2 - 3, ox = X.sand.ox || 0, oz = X.sand.oz || 0, cl = (v, o) => Math.max(o - lim, Math.min(o + lim, v));
const x0 = cl(p.x + fx * 3, ox), z0 = cl(p.z + fz * 3, oz), x1 = cl(p.x + fx * 9, ox), z1 = cl(p.z + fz * 9, oz);
const reg = new Region(X.sand.size); reg.line(x0, z0, x1, z1, 2.5, 0.6);
X.input.areaOrder(m, reg);
const trucks = X.fleet.filter((q) => q.kind === 'dumptruck'), last = new Map(), loads = [], out = [], bites = [];
let cpu = 0, frames = 0;
for (let i = 0; i < ${SECS} * 60; i++) {
  const a = process.cpuUsage(); tick(); const c = process.cpuUsage(a); cpu += (c.user + c.system) / 1000; frames++;
  {
    const H = m.hheap || m.heap, L = m.load, was = m._lgL || 0; m._lgL = L;
    if (H && was > 5 && L < was - 0.01 && !m._lgOut) {
      m._lgOut = true; H.dirty = true; H.draw();
      let peak = -9, n = 0; for (let q = 0; q < H.h.length; q++) { if (H.h[q] > 1e-3) n++; peak = Math.max(peak, H.fl[q] + H.h[q]); }
      bites.push({ bite: bites.length + 1, t: Math.round(i / 60), load: +was.toFixed(1), heap: +H.total.toFixed(1), top: +peak.toFixed(2), cells: n });
      out.push({ name: 'bucket ' + bites.length, nx: H.nx, nz: H.nz, w: H.w, l: H.l, h: [...H.h].map((v, q) => +(H.fl[q] + v).toFixed(3)), c: [...H.col].map((v) => +v.toFixed(3)), has: [...H.h].map((v) => v > 1e-3 ? 1 : 0), cv: [...H.cv].map((v) => +v.toFixed(3)), fl: [...H.fl] });
    }
    if (L < 0.5) m._lgOut = false;
  }
  for (const tr of trucks) {
    const H = tr.heap; if (!H) continue;
    const was = last.get(tr) || 0; last.set(tr, tr.tilt);
    if (was < 0.05 && tr.tilt >= 0.05 && H.total > 1) {
      let peak = 0, pq = 0; const cols = new Set(); let n = 0;
      for (let q = 0; q < H.h.length; q++) { if (H.h[q] > 1e-3) { n++; cols.add([0, 1, 2].map((k) => Math.round(H.col[q * 3 + k] * 20)).join()); } if (H.h[q] > peak) { peak = H.h[q]; pq = q; } }
      loads.push({ truck: trucks.indexOf(tr), t: Math.round(i / 60), load: +tr.load.toFixed(1), heap: +H.total.toFixed(1), peak: +peak.toFixed(2), at: [+H.cx(pq % H.nx).toFixed(2), +H.cz((pq / H.nx) | 0).toFixed(2)], cells: n, colours: cols.size });
      out.push({ name: 'game load ' + loads.length, nx: H.nx, nz: H.nz, w: H.w, l: H.l, h: [...H.h].map((v, q) => +(H.fl[q] + v).toFixed(3)), c: [...H.col].map((v) => +v.toFixed(3)), has: [...H.h].map((v) => v > 1e-3 ? 1 : 0), cv: (H.draw(), [...H.cv].map((v) => +v.toFixed(3))) });
    }
  }
}
for (const l of loads) console.log(JSON.stringify(l));
for (const b of bites) console.log(JSON.stringify(b));
console.log(JSON.stringify({ loads: loads.length, bites: bites.length, biteLoads: bites.map((b) => b.load), frameMs: +(cpu / frames).toFixed(2), peaks: loads.map((l) => l.peak), drift: loads.map((l) => +(l.load - l.heap).toFixed(1)) }));
if (process.env.HEAPOUT) (await import('fs')).writeFileSync(process.env.HEAPOUT, JSON.stringify(out));
process.exit(0);
`;
fs.writeFileSync(path.join(RUN, 'run.mjs'), PRE + BODY);
const r = spawnSync(process.execPath, ['run.mjs'], { cwd: RUN, encoding: 'utf8', maxBuffer: 1 << 26 });
const lines = (r.stdout || '').trim().split('\n').filter((l) => l.startsWith('{'));
console.log(lines.length ? lines.join('\n') : (r.stderr || r.stdout || '').slice(-3000));
fs.rmSync(RUN, { recursive: true, force: true });
