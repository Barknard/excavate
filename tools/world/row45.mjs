// Row 45: dig depth shows from above. Every ground vertex carries how far it lies below the ground as laid (a byte,
// 64 a unit: terrain.js digByte), which the ground shader turns into a darker floor and layered walls. A pit dug a
// unit deep in the Nature Preserve's yard and in the sandbox must carry about a unit there, and untouched ground none;
// a fresh sandbox fill takes the new ground as laid. node tools/world/harness.mjs tools/world/row45.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', mode = process.argv[3] || 'preserve';   // one game a run: preserve, then sandbox
const bad = [];
const ok = (c, m) => { if (!c) bad.push(m); };
function dig(s, x, z) {   // a pit a unit deep (a few bites, as a bucket takes it)
  const h0 = s.heightAt(x, z);
  for (let q = 0; q < 12; q++) s.cutBelow(x, z, 0.9, h0 - 1, 1e9, {});
  return h0 - s.heightAt(x, z);
}
if (mode === 'preserve') {
  const { X, run } = await boot(`?preserve=1&skip=1&seed=${seed}`, { fixedDice: +seed });
  run(1);
  const s = X.sand, T = X.preserve.terrain, x = 6, z = 6, d = dig(s, x, z);
  run(1);
  const at = (px, pz) => {
    for (const sl of T.slots) {
      if (!sl.built) continue;
      const a = Math.round((px - (-96 + sl.cx * 16)) / s.dx), b = Math.round((pz - (-80 + sl.cz * 16)) / s.dx);
      if (a < 0 || b < 0 || a > 128 || b > 128) continue;
      const v = b * 129 + a;
      return { dig: sl.gmat3.array[v * 4 + 2] / 64, over: sl.gmat3.array[v * 4 + 3] / 64, y: sl.pos.array[v * 3 + 1], ref: sl.ref[v], h: s.heightAt(px, pz) };
    }
    return null;
  };
  const p = at(x, z), q = at(-12, 10);
  console.log('preserve pit', d.toFixed(2), 'deep: shown', p && p.dig.toFixed(2), 'untouched', q && q.dig.toFixed(2), 'loose over rock', p && p.over.toFixed(2));
  ok(p && Math.abs(p.dig - (p.ref - p.y)) < 0.03 && p.dig > 0.3, 'preserve pit depth shown ' + (p && p.dig));   // (the vertex's own depth below the ground as laid)
  // (the pit refills part way as its walls slump, by a dice roll per cell: 0.5 to 0.9 of a unit stays open across seeds)
  ok(q && q.dig < 0.05, 'preserve untouched ground shows a dig');
  ok(p && p.over > 1, 'preserve loose ground over rock');
}
if (mode === 'sandbox') {
  const { X, run } = await boot(`?skip=1`, { fixedDice: +seed });
  run(1);
  const s = X.sand, T = X.terrain, x = 3, z = 2, d = dig(s, x, z);
  run(1);
  const k = (x, z) => { const [i, j] = s.toCell(x, z); return Math.round(j) * s.n + Math.round(i); };
  const shown = T.gmat2.array[k(x, z) * 4 + 1] / 64, flat = T.gmat2.array[k(-10, -6) * 4 + 1] / 64;
  console.log('sandbox pit', d.toFixed(2), 'deep: shown', shown.toFixed(2), 'untouched', flat.toFixed(2));
  ok(Math.abs(shown - (T.ref[k(x, z)] - s.h[k(x, z)])) < 0.03 && shown > 0.6, 'sandbox pit depth shown ' + shown);
  ok(flat < 0.05, 'sandbox untouched ground shows a dig');
  s.fill(3.5, 1, true); run(1);
  const after = T.gmat2.array[k(x, z) * 4 + 1] / 64;
  ok(after < 0.05, 'a fresh fill still shows the old pit ' + after.toFixed(2));
}
console.log(bad.length ? 'NOT OK row45 ' + bad.join('; ') : 'OK row45 (' + mode + ') dig depth reaches the ground shader in the preserve and the sandbox');
process.exit(bad.length ? 1 : 0);
