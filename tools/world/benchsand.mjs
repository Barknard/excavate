// Perf work: time the sand's step (or one part of it) from a snapshot (tools/world/snapsand.mjs), and hash what it
// leaves, so a faster version can be checked to give the very same sand and water.
// node tools/world/benchsand.mjs <gamedir> [snapshot] [steps] [method]
import v8 from 'node:v8';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.argv[2], snap = process.argv[3] || '/tmp/sand-snap.bin', steps = +(process.argv[4] || 120), method = process.argv[5] || 'step';
const { Sand } = await import(pathToFileURL(path.join(dir, 'src/sim.js')).href);
const { n, size, keep } = v8.deserialize(fs.readFileSync(snap));
const fresh = () => { const S = new Sand(n, size); for (const [k, v] of Object.entries(keep)) S[k] = ArrayBuffer.isView(v) ? v.slice() : Array.isArray(v) ? v.slice() : v; return S; };
const hash = (S) => { let h = 0; for (const k of Object.keys(keep).sort()) { const v = S[k]; if (!ArrayBuffer.isView(v)) { h = (Math.imul(h, 31) + (typeof v === 'number' ? Math.round(v * 1e9) : String(v).length)) | 0; continue; } const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); for (let i = 0; i < u.length; i++) h = (Math.imul(h, 31) + u[i]) | 0; } return h; };
const run = () => { const S = fresh(); const t0 = process.hrtime.bigint(); for (let s = 0; s < steps; s++) { if (method === 'step') S.step(1 / 60); else { S.frame++; S[method](1 / 60 * (method === 'stepWater' ? 0.45 : 1)); } } return [Number(process.hrtime.bigint() - t0) / 1e6 / steps, S]; };
for (let w = 0; w < 2; w++) run();   // warm up
const ts = []; let last;
for (let r = 0; r < 5; r++) { const [t, S] = run(); ts.push(t); last = S; }
ts.sort((a, b) => a - b);
console.log(`${method}: median ${ts[2].toFixed(3)} ms, best ${ts[0].toFixed(3)} ms over ${steps} steps; hash ${hash(last)}; waterOn ${last.waterOn}`);
