// Row 67: grains keep out of the things lying on the sand (the crane's rocks, the log, the toys): poured over one, they
// land on it and slide off rather than passing through it.
import { boot } from './boot.mjs';
const { X, run } = await boot('?skip=1&seed=7', { fixedDice: 7 });
run(0.5);
const crane = X.fleet.find ? X.fleet.find((m) => m.kind === 'crane') : null;
const toys = (crane && crane.props && crane.props.toys) || [];
const G = X.particles.grains, s = X.sand;
const big = toys.filter((t) => t.st === 'out' && t.spec.h >= 0.3).slice(0, 4);
let inside = 0, looks = 0;
for (const t of big) {
  G.drop(t.x, t.y + t.spec.h + 1.5, t.z, 0, 0.1, 30, t.spec.r * 0.6);
  for (let f = 0; f < 90; f++) {
    run(1 / 60);
    for (let i = 0; i <= G.hi; i++) {
      if (!G.st[i]) continue;
      const x = G.p[i * 3], y = G.p[i * 3 + 1], z = G.p[i * 3 + 2];
      looks++;
      if (Math.hypot(x - t.x, z - t.z) < t.spec.r * 0.6 && y < t.y + t.spec.h * 0.6 && y > s.heightAt(x, z) + 0.05) inside++;
    }
  }
}
const share = inside / Math.max(1, looks);
console.log(`things on the sand: ${big.length}, grain looks ${looks}, inside one ${inside} (${(share * 100).toFixed(2)}%)`);
const ok = big.length > 0 && looks > 500 && share < 0.01;
console.log(ok ? 'row67p OK' : 'NOT OK row67p');
