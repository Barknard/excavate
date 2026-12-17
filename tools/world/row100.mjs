// Row 100 (ground side): how far a loaded tyre sinks, by kind and wetness (materials.js sink, feelOf's out.sink, so
// sand.groundFeel(x, z).sink): damp sand is firm, dry sand gives some, soaked sand and wet clay give most; gravel and
// rock hardly at all; rolled ground less than fresh dug; standing water counts as soaked.
// node tools/world/harness.mjs tools/world/row100.mjs [seed]
import { boot } from './boot.mjs';
const { X, run } = await boot(`?skip=1&seed=${process.argv[2] || '7'}`);
const s = X.sand;
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { feelOf, GROUND, KIND } = await import('./src/materials.js');
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const sk = (g, u, pack = 128) => feelOf(g, u * GROUND[g].mMax, pack, {}).sink;
const S = KIND.sand, C = KIND.clay, V = KIND.gravel, M = KIND.mud, R = KIND.rock;
const sd = sk(S, 0), sp = sk(S, GROUND[S].mPeak), ss = sk(S, 1);
need(sp < 0.5 * sd && ss > 1.5 * sd, `sand: a tyre sinks ${(sd * 100).toFixed(1)} cm dry, ${(sp * 100).toFixed(1)} damp, ${(ss * 100).toFixed(1)} soaked`);
need(sk(C, 1) > 8 * sk(C, 0.2) && sk(C, 1) > ss, `clay: ${(sk(C, 0.2) * 100).toFixed(1)} cm dry, ${(sk(C, 1) * 100).toFixed(1)} at its limit`);
need(sk(V, 1) < 0.05 && sk(R, 1) === 0 && sk(M, 0.5) > sd, `gravel ${(sk(V, 1) * 100).toFixed(1)} cm soaked, rock ${sk(R, 1)}, mud ${(sk(M, 0.5) * 100).toFixed(1)}`);
need(sk(S, 0, 255) < 0.6 * sk(S, 0, 128) && sk(S, 0, 0) > 1.3 * sk(S, 0, 128), `dry sand rolled ${(sk(S, 0, 255) * 100).toFixed(1)} cm, undisturbed ${(sk(S, 0) * 100).toFixed(1)}, fresh dug ${(sk(S, 0, 0) * 100).toFixed(1)}`);
// in the world: a patch of damp sand, then the same under a puddle
const [ci, cj] = s.toCell(s.ox + 6, s.oz + 6), k = Math.round(cj) * s.n + Math.round(ci);
s.setGround(k, S, S); s.m[k] = GROUND[S].mPeak; s.pack[k] = 128; s.w[k] = 0;
const x = s.ox + 6, z = s.oz + 6, a = s.groundFeel(x, z).sink;
s.w[k] = 0.1; const b = s.groundFeel(x, z).sink;
need(Number.isFinite(a) && b > 3 * a, `groundFeel: damp sand ${(a * 100).toFixed(1)} cm, under a puddle ${(b * 100).toFixed(1)} cm`);
console.log(fails.length ? `row100 NOT OK (${fails.length})` : 'row100 OK');
process.exit(fails.length ? 1 : 0);
