// Row 69 (W part, sounds): the visuals of worked ground, a tree going over and a log set down call audio.touch with
// the kind that is touched (lane A's sounds). A stand-in audio records the calls.
// node tools/world/harness.mjs tools/world/row69s.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: 12345 });
const s = X.sand, D = X.preserve.fell, P = X.particles;
X.weather.set('clear', true); X.weather.left = 1e9;
run(1);
const calls = [];
const fake = { touch(kind, x, z, v, st) { calls.push([kind, x, z, v, st]); return true; } };
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
need(P.audio === X.audio, 'the preserve hands particles the game audio');
P.audio = fake; D.audio = fake;
const KINDS = new Set(['sand', 'soil', 'dirt', 'grass', 'gravel', 'rock', 'redrock', 'clay', 'mud', 'snow', 'water', 'tree', 'treefall', 'log', 'chips']);
const x = s.ox + 3, z = s.oz + 3, g = s.heightAt(x, z);
// dry ground of each kind, worked
for (const k of [0, 1, 2, 3, 4, 6, 7, 8]) {
  calls.length = 0;
  const [ci, cj] = s.toCell(x, z), c = Math.round(cj) * s.n + Math.round(ci);
  for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const kk = c + dj * s.n + di; s.mat[kk] = k; s.m[kk] = 0; s.w[kk] = 0; }
  P.spray({ x, y: g, z }, 6);
  const name = calls[0] && calls[0][0];
  need(calls.length === 1 && KINDS.has(name), `kind ${k}: worked sounds as '${name}'`);
}
calls.length = 0;
P.worked({ x, y: g, z }, 6, 1);
const [ci, cj] = s.toCell(x, z), c = Math.round(cj) * s.n + Math.round(ci);
for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const kk = c + dj * s.n + di; s.mat[kk] = 1; s.m[kk] = 1; }
calls.length = 0; P.worked({ x, y: g, z }, 6, 1);
need(calls[0] && calls[0][0] === 'soil' && calls[0][4] === 'mud', `soaked soil: soil, state mud (${calls[0] && calls[0].join(' ')})`);
for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) s.w[c + dj * s.n + di] = 0.2;
calls.length = 0; P.worked({ x, y: g, z }, 6, 1);
need(calls[0] && calls[0][0] === 'water' && calls[0][4] === 'flooded', `in water: water, flooded (${calls[0] && calls[0].join(' ')})`);
calls.length = 0; P.pour({ x, y: g + 1, z }, g, 6, 0, 2);
need(calls.some((q) => q[0] === 'gravel'), 'a gravel load pouring sounds as gravel');
// a tree going over: treefall at the start, chips at the stump, then nothing more from the old creak and whump
const F = X.preserve.flora;
let tk = null, ti = -1;
for (const kind of ['pine', 'leafy', 'bigtree']) { const it = F.kinds[kind].items; for (let i = 0; i < it.n; i++) if (it.alive[i] && s.inside(it.x[i], it.z[i], 4)) { tk = kind; ti = i; break; } if (tk) break; }
need(!!tk, 'a tree in the window');
calls.length = 0;
D.fellTree(tk, ti, 1, 0);
need(calls.some((q) => q[0] === 'treefall') && calls.some((q) => q[0] === 'chips'), `tree over: ${calls.map((q) => q[0]).join(' ')}`);
run(240);
need(D.toys.some((t) => t.k === 'log'), 'it lies as a log');
// a log set down by the hand
const lg = D.toys.find((t) => t.k === 'log');
D.hold(lg); calls.length = 0; D.release(lg);
need(calls.some((q) => q[0] === 'log' || q[0] === 'water'), `a log set down: ${calls.map((q) => q[0]).join(' ')}`);
need(calls.every((q) => q[3] >= 0.2 && q[3] <= 1 && isFinite(q[1]) && isFinite(q[2])), 'strength 0.2..1 and a place for every call');
console.log(fails.length ? `FAILED ${fails.length}` : 'OK');
process.exit(fails.length ? 1 : 0);
