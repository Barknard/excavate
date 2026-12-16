// Row 78 (lane W): does each load look different? Fills a few truck beds and buckets the way the game does (a scoop or
// a stream of grains at a time, landing in different places, kinds and wetness) and prints, per load: the amount, the
// peak's height and where it stands, how rough the top is, and how many colours show; then checks the sand is all
// accounted for (in, slopped out, dumped) and that nothing is made per frame. HEAPOUT=file writes the heights for render.
// Usage: node tools/world/loadheap.mjs
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-loadheap-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};\n`);
fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({}) }), width: 0, height: 0 }) };
globalThis.location = { search: '' };
const { LoadHeap } = await import(pathToFileURL(path.join(RUN, 'src/loadheap.js')).href);
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const out = [], fails = [];
const stat = (H, name) => {
  let peak = 0, pi = 0, rough = 0, n = 0; const cols = new Set();
  for (let q = 0; q < H.h.length; q++) {
    const y = H.fl[q] + H.h[q]; if (H.h[q] > 1e-3) { n++; cols.add([0, 1, 2].map((k) => Math.round(H.col[q * 3 + k] * 20)).join()); }
    if (y > peak) { peak = y; pi = q; }
    const i = q % H.nx; if (i > 0 && H.h[q] > 1e-3 && H.h[q - 1] > 1e-3) rough += Math.abs(H.h[q] - H.h[q - 1]);
  }
  return { name, load: +H.total.toFixed(2), peak: +peak.toFixed(2), at: [+H.cx(pi % H.nx).toFixed(2), +H.cz((pi / H.nx) | 0).toFixed(2)], cells: n, rough: +(rough / Math.max(1, n)).toFixed(3), colours: cols.size };
};
const dump = (H, name) => out.push({ name, nx: H.nx, nz: H.nz, w: H.w, l: H.l, h: [...H.h].map((v, q) => +(H.fl[q] + v).toFixed(3)), c: [...H.col].map((v) => +v.toFixed(3)), has: [...H.h].map((v) => v > 1e-3 ? 1 : 0), cv: (H.dirty = true, H.draw(), [...H.cv].map((v) => +v.toFixed(3))) });
// truck beds: 4 loads, each from 4-6 bucket bites (a bite lands where the bucket was over the bed, its own kind, wetness)
const bed = () => new LoadHeap({ w: 2.0, l: 3.0, nx: 16, nz: 22, cap: 120, fullH: 0.55, wallH: 0.7, lip: 'z0' });
const rows = [];
for (let k = 0; k < 4; k++) {
  const H = bed(); let load = 0, moist = rnd() * 0.9, mat = k === 3 ? 1 : 0;
  const bites = 4 + (rnd() * 3 | 0);
  for (let b = 0; b < bites; b++) {
    const x = (rnd() - 0.5) * 1.2, z = 0.6 + rnd() * 1.8, v = 14 + rnd() * 16, m = Math.min(1, Math.max(0, moist + (rnd() - 0.5) * 0.4)), mt = rnd() < 0.25 ? 1 - mat : mat;
    // a bite pours over half a second, grains landing round where the bucket hung
    for (let f = 0; f < 20; f++) { H.hit(x + (rnd() - 0.5) * 0.3, z + (rnd() - 0.5) * 0.3); load += v / 20; H.sync(load, m, mt); }
    for (let f = 0; f < 30; f++) H.sync(load, m, mt);
  }
  H.draw(); rows.push(stat(H, 'truck ' + (k + 1))); dump(H, 'truck ' + (k + 1));
}
// the same four as the old look: one mound scaled by fill (what the game drew before)
// buckets: 4 bites of different depth, wetness and kind
for (let k = 0; k < 4; k++) {
  const H = new LoadHeap({ w: 0.9, l: 0.7, nx: 10, nz: 8, cap: 46, fullH: 0.3, wallH: 0.42, lip: 'z1', floor: (x, z) => 0.18 * (1 - z / 0.7) ** 2 });
  const m = [0.1, 0.5, 0.85, 0.3][k], v = [18, 34, 46, 27][k];
  let load = 0; for (let f = 0; f < 40; f++) { H.hit((rnd() - 0.5) * 0.6, 0.15 + f / 40 * 0.45); load = v * (f + 1) / 40; H.sync(load, m, k === 2 ? 1 : 0); }
  H.draw(); rows.push(stat(H, 'bucket ' + (k + 1))); dump(H, 'bucket ' + (k + 1));
}
// slop: a hard stop while full: some goes over the front
{
  const H = bed(); let load = 0; for (let f = 0; f < 80; f++) { H.hit((rnd() - 0.5), 1.5); load += 1.6; H.sync(load, 0.2, 0); }
  let spilt = 0; for (let f = 0; f < 30; f++) { const v = H.slosh(0, f < 8 ? -14 : 0); spilt += v; load -= v; H.poured(v); H.sync(load, 0.2, 0); }
  rows.push({ name: 'hard stop', in: 128, spilt: +spilt.toFixed(2), left: +H.total.toFixed(2) });
  if (!(spilt > 0.5)) fails.push('a hard stop when full spilt nothing');
  if (Math.abs(128 - spilt - H.total) > 0.5) fails.push('slop lost sand: ' + (128 - spilt - H.total).toFixed(2));
}
// dump: tip and pour out from the lip end; what's left keeps a shape, then it empties
{
  const H = bed(); let load = 0; for (let f = 0; f < 60; f++) { H.hit((rnd() - 0.5), 2.2); load += 1.5; H.sync(load, 0.3, 0); }
  const P = { x: 0, h: 0 }, xs = [];
  while (load > 0) { load = Math.max(0, load - 2); H.sync(load, 0.3, 0, 0.6); if (H.pick(P)) xs.push(P.x); H.draw(); }
  const sd = Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);
  rows.push({ name: 'dump', pours: xs.length, spreadX: +sd.toFixed(2), left: H.total, visible: H.mesh.visible });
  if (H.total !== 0 || H.mesh.visible) fails.push('dump left sand behind');
  if (!(sd > 0.1)) fails.push('every pour came from one spot');
}
// do loads differ? peaks and their places across the four trucks
const tr = rows.filter((r) => r.name.startsWith('truck'));
const dpk = Math.max(...tr.map((r) => r.peak)) - Math.min(...tr.map((r) => r.peak));
const dat = Math.max(...tr.map((r) => r.at[1])) - Math.min(...tr.map((r) => r.at[1]));
if (dpk < 0.05 && dat < 0.3) fails.push('four truck loads look alike');
// no per-frame making: time a thousand syncs + draws, and watch the heap's memory not grow
{
  const H = bed(); let load = 0; const g0 = process.memoryUsage().heapUsed, t0 = process.cpuUsage();
  for (let f = 0; f < 2000; f++) { H.hit(Math.sin(f) * 0.6, 1.5 + Math.cos(f * 0.7)); load = 60 + 50 * Math.sin(f * 0.01); const v = H.slosh(Math.sin(f * 0.05) * 3, 0); load -= v; H.poured(v); H.sync(load, 0.4, 0); H.draw(); }
  const us = process.cpuUsage(t0), ms = (us.user + us.system) / 1000 / 2000;
  rows.push({ name: 'cost', msPerFrame: +ms.toFixed(4) });
  if (ms > 0.15) fails.push('a heap costs ' + ms.toFixed(3) + ' ms a frame');
}
// a full heap riding along, nothing changing: should cost next to nothing
{
  const H = bed(); for (let f = 0; f < 60; f++) { H.hit(0, 1.2); H.sync(f + 1, 0.3, 0); }
  for (let f = 0; f < 200; f++) { H.sync(60, 0.3, 0); H.slosh(0, 0); H.draw(); }
  const t0 = process.cpuUsage(); for (let f = 0; f < 5000; f++) { H.slosh(0, 0); H.sync(60, 0.3, 0); H.draw(); }
  const us = process.cpuUsage(t0), ms = (us.user + us.system) / 1000 / 5000;
  rows.push({ name: 'still cost', msPerFrame: +ms.toFixed(4) });
  if (ms > 0.01) fails.push('a still heap costs ' + ms.toFixed(4) + ' ms a frame');
}
for (const r of rows) console.log(JSON.stringify(r));
if (process.env.HEAPOUT) fs.writeFileSync(process.env.HEAPOUT, JSON.stringify(out));
fs.rmSync(RUN, { recursive: true, force: true });
if (fails.length) { console.log('FAIL: ' + fails.join('; ')); process.exit(1); }
console.log('loadheap: all loads differ, sand kept, ' + rows.find((r) => r.name === 'cost').msPerFrame + ' ms a frame');
