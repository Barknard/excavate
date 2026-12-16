// Row 62: the Nature Preserve's start yard holds a few stockpiles (sand, soil, gravel road base, rock) as real heaps of
// the sim's ground, clear of the parked fleet, the tower crane and the tracks, and they rest as laid (no slow slump
// that keeps the sim awake). The depot API (preserve.depot) finds them and says how much is left; a bucket bite takes
// the pile's own kind; the smooth button brings them back full. node tools/world/harness.mjs tools/world/row62.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: +seed });
run(1);
X.weather.set('clear', true); X.weather.left = 1e9;
const s = X.sand, P = X.preserve, D = P.depot, BASE = 3.5, NAMES = ['sand', 'soil', 'gravel', 'rock'];
const bad = [];
const ok = (c, m) => { if (!c) bad.push(m); };
ok(D && D.piles.length === 4, 'four piles');
ok(NAMES.every((k) => D.kinds().includes(k)), 'kinds ' + D.kinds());
const peak = (p) => { let t = 0; for (let a = -0.5; a <= 0.5; a += 0.125) for (let b = -0.5; b <= 0.5; b += 0.125) t = Math.max(t, s.heightAt(p.x + a, p.z + b)); return t - BASE; };
const homes = X.fleet.filter((m) => m.root).map((m) => ({ k: m.kind, x: m.root.position.x, z: m.root.position.z, r: m.kind === 'crane' ? 1.75 : 3 }));
const first = new Map();
for (const p of D.piles) {
  const a = D.amount(p), pk = peak(p), [ci, cj] = s.toCell(p.x, p.z), mat = s.mat[Math.round(cj) * s.n + Math.round(ci)];
  first.set(p, { a, pk });
  console.log(p.name, 'at', p.x, p.z, 'amount', a.toFixed(2), 'peak', pk.toFixed(2), 'top kind', mat);
  ok(a > 4, p.name + ' too small ' + a.toFixed(2));
  ok(pk > 1, p.name + ' too low ' + pk.toFixed(2));
  ok(mat === p.kind, p.name + ' top kind ' + mat);
  for (const h of homes) { const c = Math.hypot(h.x - p.x, h.z - p.z) - p.r - h.r; ok(c > 0.6, `${p.name} too near ${h.k} (${c.toFixed(2)})`); }
  ok(P.store.world.trackNear(p.x, p.z, 0) < 0.01, p.name + ' on a track');
  ok(D.find(p.name, 0, 0) === p && D.find(p.kind) === p, p.name + ' find');
  const sp = D.scoopAt(p, 0, 0); ok(sp && Math.hypot(sp.x - p.x, sp.z - p.z) < p.r, p.name + ' scoop spot');
}
for (const p of D.piles) for (const q of D.piles) if (p !== q) ok(Math.hypot(p.x - q.x, p.z - q.z) > p.r + q.r + 0.5, `${p.name} touches ${q.name}`);
// they rest as laid
const pos0 = homes.map((h) => [h.x, h.z]);
for (const p of D.piles) { const [a, b] = s.toCell(p.x - p.r - 1, p.z - p.r - 1), [c, d] = s.toCell(p.x + p.r + 1, p.z + p.r + 1); s.wakeCells(Math.floor(a), Math.floor(b), Math.ceil(c), Math.ceil(d)); }   // (stirred, as by a machine passing)
run(20);
for (const p of D.piles) {
  const f = first.get(p), a = D.amount(p), pk = peak(p);
  console.log(p.name, 'after 20 s: amount', a.toFixed(2), 'peak', pk.toFixed(2));
  ok(Math.abs(a - f.a) < 0.04 * f.a, p.name + ' amount drifted');
  ok(f.pk - pk < 0.15, p.name + ' slumped ' + (f.pk - pk).toFixed(2));
}
const moved = X.fleet.filter((m, i) => m.root && Math.hypot(m.root.position.x - pos0[i][0], m.root.position.z - pos0[i][1]) > 0.3);
ok(moved.length === 0, 'machines moved: ' + moved.map((m) => m.kind));
// a bucket bite takes the pile's own kind, and the amount goes down by what it took
const g = D.find('gravel'), a0 = D.amount(g), mo = {};
const got = s.cutBelow(g.x, g.z, 0.6, BASE + 0.2, 1e9, mo) * s.dx * s.dx;
ok(mo.mat === g.kind, 'bite took kind ' + mo.mat);
ok(Math.abs(a0 - D.amount(g) - got) < 0.05 * got + 0.02, `amount fell ${(a0 - D.amount(g)).toFixed(2)} for a bite of ${got.toFixed(2)}`);
// the smooth button: back full
P.reset(); run(1);
ok(Math.abs(D.amount(g) - first.get(g).a) < 0.04 * first.get(g).a, 'reset refills ' + D.amount(g).toFixed(2));
console.log(bad.length ? 'NOT OK: ' + bad.join('; ') : 'OK row 62');
process.exit(bad.length ? 1 : 0);
