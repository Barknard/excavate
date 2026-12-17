// Water realism audit (Eddie, Dec 17 04:17Z: "it doesn't flow like real water. in any way..."). Builds small test
// grounds of plain sand in free corners of the sandbox and measures what the water does on each, in real seconds and
// metres, against what real water does:
//  slope: a hold of the pour tool at the top of a tilted plane: how fast and how far it runs downhill, how far it
//         climbs uphill, how wide the stream is, its speed, how much soaks in
//  flat:  the same pour on flat ground: how the wet patch spreads and slows
//  bowl:  a pour off to one side of a bowl: where the water ends up (it should gather at the lowest point)
//  dam:   a pool 0.1 m deep held by a wall that is taken away: the front's speed (real water: 2 sqrt(g h) = 2 m/s)
//  pipe:  a steady stream down a trench that narrows: speed in the wide and the narrow part
// node tools/world/harness.mjs tools/nature/wateraudit.mjs [seed] [which...]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7', only = process.argv.slice(3);
const { X, frame, run } = await boot(`?skip=1&season=summer&seed=${seed}`, { fixedDice: +seed });
X.weather.set('clear', true); X.weather.left = 1e9;
run(0.5);
const { KIND, GROUND } = await import('./src/materials.js');
const { WATER_PACE } = await import('./src/sim.js');
const s = X.sand, I = X.input, n = s.n, dx = s.dx;
const SAND = KIND.sand, MDAMP = GROUND[SAND].mPeak;   // damp sand, as a fresh sandbox mostly is not (see m0)
console.log(`sandbox ${s.size} m, ${n} cells of ${dx} m, water pace ${WATER_PACE}, brush ${I.brushR}`);
const parked = X.fleet.map((m) => m.root ? [m.root.position.x, m.root.position.z] : null).filter(Boolean);
const spots = [];
for (let zz = -22; zz <= 22; zz += 11) for (let xx = -22; xx <= 22; xx += 11) {
  const x = s.ox + xx, z = s.oz + zz;
  if (parked.every(([px, pz]) => Math.hypot(px - x, pz - z) > 8)) spots.push([x, z]);
}
const spot = () => spots.shift();
// a patch W x L metres (x across, z along) of loose plain sand at moisture m, height from fn(u, v) (metres from the
// patch's middle), with a rim 0.6 m high round it so nothing leaves
function patch(x, z, W, L, fn, m = s.m[s.toCell(x, z).map(Math.round)[1] * n + s.toCell(x, z).map(Math.round)[0]]) {
  const [ci, cj] = s.toCell(x, z).map(Math.round), hw = Math.round(W / 2 / dx), hl = Math.round(L / 2 / dx);
  const h0 = s.heightAt(x, z);
  for (let j = cj - hl - 3; j <= cj + hl + 3; j++) for (let i = ci - hw - 3; i <= ci + hw + 3; i++) {
    const k = j * n + i, u = (i - ci) * dx, v = (j - cj) * dx, rim = Math.abs(i - ci) > hw || Math.abs(j - cj) > hl;
    s.h[k] = rim ? h0 + 0.25 + Math.max(0, fn(0, v)) : h0 + fn(u, v);
    s.setGround(k, SAND, SAND); s.m[k] = m; s.setWaterCell(k, 0); s.pack[k] = 255; if (s.sed) s.sed[k] = 0;
  }
  s.wakeCells(ci - hw - 5, cj - hl - 5, ci + hw + 5, cj + hl + 5);
  s.markDirtyCells(ci - hw - 5, cj - hl - 5, ci + hw + 5, cj + hl + 5);
  return { ci, cj, hw, hl, h0, x, z };
}
const W = (p, fn) => { let v = 0; for (let j = p.cj - p.hl; j <= p.cj + p.hl; j++) for (let i = p.ci - p.hw; i <= p.ci + p.hw; i++) { const k = j * n + i; if (fn) fn(i - p.ci, j - p.cj, k); v += s.w[k]; } return v; };
const m0 = s.m[s.toCell(0, 0).map(Math.round)[1] * n + s.toCell(0, 0).map(Math.round)[0]];
console.log(`moisture: sandbox middle ${m0.toFixed(3)}, damp sand ${MDAMP.toFixed(3)}, most it holds ${GROUND[SAND].mMax}`);
const real = (u) => (u * WATER_PACE).toFixed(2);   // a sim speed (paced units) as metres per real second

const tests = {
  // 8% slope, 3 m wide, 8 m long; hold the pour 3 s at 1 m from the top
  slope() {
    const [x, z] = spot(), S = 0.08, p = patch(x, z, 3, 8, (u, v) => -S * v, MDAMP);
    run(0.5);
    const top = -3 * dx * 0 - 3, src = { x, z: z + top };
    const poured0 = s.poured, soak0 = s.soaked;
    let t = 0, rows = [];
    const look = () => {
      let down = -1e9, up = 1e9, wid = 0, umax = 0, dmax = 0, cnt = 0;
      const cols = new Map();
      W(p, (di, dj, k) => { if (s.w[k] > 0.002) { cnt++; const v = dj * dx; down = Math.max(down, v); up = Math.min(up, v); cols.set(di, 1); dmax = Math.max(dmax, s.w[k]); umax = Math.max(umax, Math.abs(s.ux[k]), Math.abs(s.uz[k])); } });
      wid = cols.size * dx;
      rows.push(`${t.toFixed(1)}s front ${(down - top).toFixed(2)} m below the tap, ${(top - up).toFixed(2)} m above, ${wid.toFixed(2)} m wide, deepest ${(dmax * 100).toFixed(1)} cm, fastest ${real(umax)} m/s, on top ${(W(p) / (s.poured - poured0) * 100).toFixed(0)}% of ${(s.poured - poured0).toFixed(3)} m3`);
    };
    for (let f = 0; f < 180; f++) { I.pourWater(src, 0.9 / 60, f === 0); frame(); if (f % 30 === 29) { t += 0.5; look(); } }
    for (let q = 0; q < 14; q++) { run(0.5); t += 0.5; look(); }
    console.log('SLOPE (8%, pour held 3 s 3 m above the middle)\n  ' + rows.join('\n  '));
  },
  flat() {
    const [x, z] = spot(), p = patch(x, z, 6, 6, () => 0, MDAMP);
    run(0.5);
    const poured0 = s.poured;
    let t = 0, rows = [];
    const look = () => {
      let r = 0, cnt = 0, dmax = 0, umax = 0;
      W(p, (di, dj, k) => { if (s.w[k] > 0.002) { cnt++; r = Math.max(r, Math.hypot(di, dj) * dx); dmax = Math.max(dmax, s.w[k]); umax = Math.max(umax, Math.abs(s.ux[k]), Math.abs(s.uz[k])); } });
      rows.push(`${t.toFixed(1)}s wet ${(cnt * dx * dx).toFixed(2)} m2 out to ${r.toFixed(2)} m, deepest ${(dmax * 100).toFixed(1)} cm, fastest ${real(umax)} m/s, on top ${(W(p) / (s.poured - poured0) * 100).toFixed(0)}%`);
    };
    for (let f = 0; f < 120; f++) { I.pourWater({ x, z }, 0.9 / 60, f === 0); frame(); if (f % 30 === 29) { t += 0.5; look(); } }
    for (let q = 0; q < 12; q++) { run(0.5); t += 0.5; look(); }
    console.log('FLAT (pour held 2 s)\n  ' + rows.join('\n  '));
  },
  // a bowl 5 m across, 0.4 m deep, with its lowest point 1 m off the middle; pour 1.5 m the other side
  bowl() {
    const [x, z] = spot(), p = patch(x, z, 5, 5, (u, v) => 0.4 * Math.min(1, ((u - 1) ** 2 + v * v) / 6.25), MDAMP * 1.6);
    run(0.5);
    for (let f = 0; f < 90; f++) { I.pourWater({ x: x - 1.5, z }, 0.9 / 60, f === 0); frame(); }
    const rows = [];
    for (let q = 0; q < 8; q++) {
      run(1);
      let sw = 0, su = 0, sv = 0, sl = 1e9, sh = -1e9;
      W(p, (di, dj, k) => { const w = s.w[k]; if (w > 0.002) { sw += w; su += w * di * dx; sv += w * dj * dx; sl = Math.min(sl, s.h[k] + w); sh = Math.max(sh, s.h[k] + w); } });
      let lv = [];
      W(p, (di, dj, k) => { if (s.w[k] > 0.01) lv.push(s.h[k] + s.w[k]); });
      lv.sort((a, b) => a - b);
      const spread = lv.length ? (lv[Math.floor(lv.length * 0.95)] - lv[Math.floor(lv.length * 0.05)]) * 100 : 0;
      let film = 0; W(p, (di, dj, k) => { const w = s.w[k]; if (w > 0.0005 && w <= 0.01) film += w; });
      rows.push(`${q + 1}s pool (over 1 cm) surface 5-95% spread ${spread.toFixed(1)} cm over ${lv.length} cells, ${(film).toFixed(3)} m3 in films under 1 cm;`);
      rows.push(`${q + 1}s water's middle at (${(su / sw).toFixed(2)}, ${(sv / sw).toFixed(2)}) m (lowest point (1, 0)), surface ${((sh - sl) * 100).toFixed(1)} cm from level, ${(sw).toFixed(3)} m3 on top`);
    }
    console.log('BOWL (lowest point 1 m right of the middle, pour 1.5 m left)\n  ' + rows.join('\n  '));
  },
  // a pool 1 m long, 0.1 m deep at one end of a flat wet channel 8 m long (wet sand, so little soaks); the wall goes
  dam() {
    const [x, z] = spot(), p = patch(x, z, 1, 8, () => 0, MDAMP);
    run(0.5);
    for (let j = p.cj - p.hl; j < p.cj - p.hl + Math.round(1 / dx); j++) for (let i = p.ci - p.hw; i <= p.ci + p.hw; i++) s.setWaterCell(j * n + i, 0.1);
    s.wakeCells(p.ci - p.hw - 2, p.cj - p.hl - 2, p.ci + p.hw + 2, p.cj + p.hl + 2);
    s.waterOn = true;
    const rows = [], j0 = p.cj - p.hl + Math.round(1 / dx);
    let t = 0;
    for (let q = 0; q < 16; q++) {
      run(0.25); t += 0.25;
      let fr = 0; W(p, (di, dj, k) => { if (s.w[k] > 0.003) fr = Math.max(fr, (p.cj + dj - j0) * dx); });
      rows.push(`${t.toFixed(2)}s front ${fr.toFixed(2)} m past the wall`);
    }
    const prof = []; for (let v = -4; v <= 4; v += 0.5) { const k = (p.cj + Math.round(v / dx)) * n + p.ci; prof.push((s.w[k] * 100).toFixed(1)); }
    rows.push('depth cm along the channel, every 0.5 m: ' + prof.join(' '));
    if (process.env.DBGW) { const B = 16; const wk = []; for (let v = -4; v <= 4; v += 1) { const j = p.cj + Math.round(v / dx); wk.push(`${v}:${s.wake[((j / B) | 0) * s.nb + ((p.ci / B) | 0)]}/${s.wetBlock[((j / B) | 0) * s.nb + ((p.ci / B) | 0)]}`); } rows.push('wake/wet by block: ' + wk.join(' ') + ` waterOn ${s.waterOn} cj ${p.cj} ci ${p.ci} h0 ${p.h0.toFixed(2)}`);
      const fr = []; for (let v = -1.5; v <= 0.75; v += 0.125) { const k = (p.cj + Math.round(v / dx)) * n + p.ci; fr.push(`${(s.w[k]*1000).toFixed(1)}|${((s.h[k]-p.h0)*1000).toFixed(1)}|${s.rough[k]}`); } rows.push('front w|h mm|rough: ' + fr.join(' '));
      for (let f = 0; f < 3; f++) { frame(); const q = []; for (let j = p.cj - 5; j <= p.cj; j++) { const k = j * n + p.ci; q.push(`j${j} w${(s.w[k]*1000).toFixed(1)} uz${s.uz[k].toFixed(3)} fz${(s.fz[k]*1e6).toFixed(1)} m${s.m[k].toFixed(2)}`); } rows.push('  ' + q.join(' ')); } }
    const bed = []; for (let v = -4; v <= 4; v += 0.5) { const k = (p.cj + Math.round(v / dx)) * n + p.ci; bed.push(((s.h[k] - p.h0) * 100).toFixed(1)); }
    rows.push('bed cm (from the start, 0) along it: ' + bed.join(' '));
    console.log('DAM (0.1 m deep, real front 2 m/s: 0.5 m at 0.25 s, 2 m at 1 s)\n  ' + rows.join('\n  '));
  },
  // a trench 0.2 m deep, 1 m wide then 0.25 m wide, falling 2%, with a steady stream into its top
  pipe() {
    const [x, z] = spot();
    const p = patch(x, z, 2, 8, (u, v) => { const half = v < 0 ? 0.5 : 0.125; return (Math.abs(u) <= half ? -0.2 : 0) - 0.02 * v; }, MDAMP);
    run(0.5);
    const top = { x, z: z - 3.6 };
    let wide = 0, narrow = 0, dw = 0, dn = 0, c = 0;
    for (let f = 0; f < 600; f++) {
      s.addWater(top.x, top.z, 0.3, 0.004);
      frame();
      if (f % 120 === 119) { let tot = 0, mx = 0; W(p, (di, dj, k) => { tot += s.w[k]; mx = Math.max(mx, s.w[k]); }); console.log(`  pipe ${((f + 1) / 60).toFixed(0)}s: ${tot.toFixed(3)} m3 in the patch, deepest ${(mx * 100).toFixed(1)} cm, poured ${s.poured.toFixed(2)}`); }
      if (f >= 360 && f % 10 === 0) {
        const at = (v) => { const j = p.cj + Math.round(v / dx); let u = 0, d = 0, cnt = 0; for (let i = p.ci - 4; i <= p.ci + 4; i++) { const k = j * n + i; if (s.w[k] > 0.003) { u += s.uz[k]; d += s.w[k]; cnt++; } } return [cnt ? u / cnt : 0, cnt ? d / cnt : 0]; };
        const a = at(-1.5), b = at(1.5); wide += a[0]; narrow += b[0]; dw += a[1]; dn += b[1]; c++;
      }
    }
    const prof = [], bed = []; for (let v = -4; v <= 4; v += 0.5) { const k = (p.cj + Math.round(v / dx)) * n + p.ci; prof.push((s.w[k] * 100).toFixed(1)); bed.push(((s.h[k] - p.h0 + 0.2 + 0.02 * v) * 100).toFixed(1)); }
    if (process.env.MAP) for (let j = p.cj - p.hl; j <= p.cj + p.hl; j += 2) { let row = ''; for (let i = p.ci - p.hw - 2; i <= p.ci + p.hw + 2; i++) { const w = s.w[j * n + i]; row += w > 0.05 ? '#' : w > 0.02 ? 'o' : w > 0.005 ? '.' : w > 0.001 ? ',' : ' '; } console.log('  |' + row + '|'); }
    console.log('  pipe depth cm every 0.5 m from the top: ' + prof.join(' ') + '\n  pipe bed change cm: ' + bed.join(' '));
    console.log(`PIPE (steady 0.24 m3/s, 1 m wide then 0.25 m): wide part ${real(wide / c)} m/s ${(dw / c * 100).toFixed(1)} cm deep, narrow part ${real(narrow / c)} m/s ${(dn / c * 100).toFixed(1)} cm deep (real: about 4x faster in the narrow part, or deeper)`);
  },
};
for (const [k, fn] of Object.entries(tests)) if (!only.length || only.includes(k)) fn();
process.exit(0);
