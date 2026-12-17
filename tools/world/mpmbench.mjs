// Row 67 (method 7, MLS-MPM sand): timing and shape bench for src/mpm.js, outside the game.
// Usage: node tools/world/mpmbench.mjs [--cap 1600] [--rate 40] [--secs 6] [--mat 0] [--moist 0.2] (mat: materials.js kind index)
//   pours real sand (rate cell-height units a second) from 2.5 m up onto flat ground, then lets it settle; prints the
//   step time a frame (mean and worst), the points alive, the sand kept (in points + in the ground) and the pile's shape.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath, pathToFileURL } from 'url';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? +args[i + 1] : d; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-mpm-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};\n`);
fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
globalThis.document = { createElement: () => ({ getContext: () => null, width: 0, height: 0 }) };
process.env.MPM_CAP = String(flag('--cap', 1600));
const { Sand } = await import(pathToFileURL(path.join(RUN, 'src/sim.js')).href);
const { Mpm } = await import(pathToFileURL(path.join(RUN, 'src/mpm.js')).href);
const sand = new Sand(512, 64); sand.fill(0.9, 7, true);
const M = new Mpm(sand);
const RATE = flag('--rate', 40), SECS = flag('--secs', 6), POUR = flag('--pour', 3), MAT = flag('--mat', 0), MOIST = flag('--moist', 0.2);
const g0 = sand.heightAt(0, 0);
let vol0 = 0; for (let k = 0; k < sand.h.length; k++) vol0 += sand.h[k];
const t = []; let poured = 0, maxN = 0, work = 0;
const SETTLE = !args.includes('--nosettle');
for (let f = 0; f < SECS * 60; f++) {
  if (f < POUR * 60) { const want = RATE / 60; poured += M.add((Math.random() - 0.5) * 0.3, g0 + 2.5, (Math.random() - 0.5) * 0.3, 0, -1, 0, want, MOIST, MAT, null, 0.3); }
  const n0 = M.n, a = performance.now(); M.step(1 / 60); t.push(performance.now() - a); work += n0;
  if (SETTLE) sand.step(1 / 60);
  maxN = Math.max(maxN, M.n); if (process.env.SERIES && f % 6 === 0) console.error(f, M.n, M.nCl, t[t.length - 1].toFixed(2));
}
let vol1 = 0; for (let k = 0; k < sand.h.length; k++) vol1 += sand.h[k];
t.sort((a, b) => a - b);
const mean = t.reduce((a, b) => a + b, 0) / t.length;
const prof = []; for (let r = 0; r <= 2.4; r += 0.2) prof.push(+(sand.heightAt(r, 0) - g0).toFixed(2));
console.log(JSON.stringify({ cap: M.cap, maxPoints: maxN, left: M.n, msMean: +mean.toFixed(2), msMedian: +t[t.length >> 1].toFixed(2), ms95: +t[Math.floor(t.length * 0.95)].toFixed(2), msMax: +t[t.length - 1].toFixed(2), usPerPoint: +(t.reduce((a, b) => a + b, 0) * 1000 / Math.max(1, work)).toFixed(2),
  poured: +poured.toFixed(1), keptGround: +(vol1 - vol0).toFixed(1), inPoints: +M.inFlight().toFixed(1), dropped: +M.dropped.toFixed(1), overflow: M.overflow, melted: M.melted, profile: prof }));
fs.rmSync(RUN, { recursive: true, force: true });
