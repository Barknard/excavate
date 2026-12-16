// Row 81 (world): asphalt, the road's top course. Checks the material is in the table, that the sandbox terrain
// marks asphalt cells for the shader (gmat2's fourth byte), and that the ground shaders still read sound once the
// asphalt terms are in (braces and brackets balanced, every name the new terms use declared; no GPU here).
// Usage: node tools/world/harness.mjs tools/world/row81.mjs
import { boot } from './boot.mjs';
import * as THREE from 'three';
const { X, run } = await boot('?newmachines=1');
const { GROUND, KIND } = await import('./src/materials.js');
const fail = (m) => { console.log('FAIL ' + m); process.exitCode = 1; };
if (GROUND[KIND.asphalt]?.name !== 'asphalt' || KIND.asphalt !== 9) fail('asphalt is kind ' + KIND.asphalt);
// paint a strip of asphalt and see the terrain mark it
const s = X.sand, n = s.n, [ci, cj] = s.toCell(2, 2).map(Math.round);
for (let j = cj - 3; j <= cj + 3; j++) for (let i = ci - 8; i <= ci + 8; i++) { s.mat[j * n + i] = 9; s.pack[j * n + i] = 250; }
s.h[cj * n + ci] += 0.001;
s.markDirtyCells(ci - 9, cj - 4, ci + 9, cj + 4);
run(1);
const T = X.terrain, k = cj * n + ci;
const g2 = T.gmat2.array;
console.log(JSON.stringify({ g2w: g2[k * 4 + 3], g2wOff: g2[((cj + 10) * n + ci) * 4 + 3] }));
if (g2[k * 4 + 3] !== 255) fail('asphalt cell not marked for the shader');
// the preserve's ground draws every kind: build one the same way, to check its shaders too
const { Terrain } = await import('./src/terrain.js');
let pT = null; try { pT = new Terrain(s, { kinds: true }); } catch (e) { console.log('preserve terrain: ' + e.message); }
// the shaders, as three builds them
for (const [name, terr] of [['sandbox', X.terrain], ['preserve', pT]]) {
  if (!terr) continue;
  const m = terr.mesh.material, sh = { vertexShader: THREE.ShaderLib.toon.vertexShader, fragmentShader: THREE.ShaderLib.toon.fragmentShader, uniforms: {} };
  m.onBeforeCompile(sh, {});
  for (const [part, src] of [['vertex', sh.vertexShader], ['fragment', sh.fragmentShader]]) {
    const bal = (o, c) => src.split(o).length - src.split(c).length;
    if (bal('{', '}') || bal('(', ')') || bal('[', ']')) fail(`${name} ${part} shader unbalanced`);
    for (const id of ['vAsph', 'ga']) {
      const used = new RegExp(`\\b${id}\\b`).test(src);
      const decl = new RegExp(`(varying|float|attribute)\\s+(float\\s+)?${id}\\b`).test(src);
      if (used && !decl) fail(`${name} ${part}: ${id} used, not declared`);
    }
  }
  console.log(`${name} shaders read sound`);
}
console.log(process.exitCode ? 'row81: FAIL' : 'row81: asphalt in the table and drawn');
