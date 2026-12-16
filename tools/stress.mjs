// Excavate's stress scene (row 76, integrator): the worst a child's day asks of the game. Sandbox and preserve, every
// machine given 3 painted patches in a row (Lane U's play-test sweep, tools/playtest.mjs, NORDERS=3) and the particle
// sand on (?grains=mpm), the day run at 60 frames a second. It reports CPU frame time on this machine and an estimate
// for the iPad 2019 (the twins' slowest device), which is 2.5 to 4 times slower than this box (nature-preserve-plan.md).
// The iPad numbers are estimates from that factor: nothing here runs on an iPad, and the GPU's share is not in them
// (the renderer is a stand-in). Target: 60 frames a second means 16.7 ms a frame on the iPad.
// Usage (from the game's folder): node tools/stress.mjs [secs=60] [seed=1] [modes=sandbox,preserve]
//   JSON=<file> writes the numbers. It edits nothing in the game.
import { spawnSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
const GAME = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SECS = +(process.argv[2] || 60), SEED = +(process.argv[3] || 1), MODES = (process.argv[4] || 'sandbox,preserve').split(',');
const BUDGET = 16.7, LO = 2.5, HI = 4;
const out = {};
for (const mode of MODES) {
  const ftf = path.join(os.tmpdir(), `stress-${process.pid}-${mode}.json`);
  const r = spawnSync(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/playtest.mjs'), mode, String(SEED), String(SECS)],
    { cwd: GAME, encoding: 'utf8', timeout: 20 * 60 * 1000, env: { ...process.env, NORDERS: '3', GRAINS: 'mpm', FT: ftf } });
  if (r.status !== 0 || !fs.existsSync(ftf)) { console.log(`FAIL ${mode}: the stress scene did not run\n` + String(r.stderr || r.stdout).slice(-2000)); process.exitCode = 1; continue; }
  const ft = JSON.parse(fs.readFileSync(ftf, 'utf8')).slice(120); fs.rmSync(ftf, { force: true });   // (the first 2 s: the orders being painted)
  const s = ft.slice().sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  const mean = ft.reduce((a, b) => a + b, 0) / ft.length;
  const o = { frames: ft.length, mean: +mean.toFixed(2), med: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), worst: +s[s.length - 1].toFixed(1),
    // frames that would miss 16.7 ms on the iPad, at the low and the high factor
    missLo: ft.filter((x) => x * LO > BUDGET).length, missHi: ft.filter((x) => x * HI > BUDGET).length };
  out[mode] = o;
  const pct = (n) => (100 * n / ft.length).toFixed(1) + '%';
  console.log(`ok ${mode}: here median ${o.med} ms, mean ${o.mean}, p95 ${o.p95}, p99 ${o.p99}, worst ${o.worst} (${o.frames} frames, seed ${SEED}, ${SECS} s)` +
    ` | iPad 2019 estimate median ${(o.med * LO).toFixed(1)} to ${(o.med * HI).toFixed(1)} ms, p99 ${(o.p99 * LO).toFixed(0)} to ${(o.p99 * HI).toFixed(0)}; frames over ${BUDGET} ms: ${pct(o.missLo)} to ${pct(o.missHi)}`);
}
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify({ seed: SEED, secs: SECS, budget: BUDGET, factor: [LO, HI], ...out }, null, 1));
