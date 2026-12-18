// Ecotone & biome transition verification for Sprint 3 (Nature Preserve):
// Tests continuous Whittaker climate fields (E, T, M), ecological biome adjacency
// (zero Desert-Swamp, zero Snow-Jungle), smooth multi-metre ecotones without 1-cell cliffs,
// continuous winter snowline & organic super-ellipse yard apron, and valid ground/moisture
// bounds across summer & winter ChunkStore (including fine-chunk fillInto).
// Usage: node tools/world/harness.mjs tools/world/biomes_transition.mjs [seed]

import { World, B, G, BIOMES } from './src/biomes.js';
import { ChunkStore, MAP_X0, MAP_X1, MAP_Z0, MAP_Z1, LX, LZ, CS, YARD, NCX, NCZ, FINE } from './src/chunks.js';
import { GROUND } from './src/materials.js';
import { season } from './src/season.js';

const seeds = process.argv[2] ? [+process.argv[2]] : [5, 7, 42];
let bad = 0;

function check(cond, msg) {
  if (!cond) {
    console.log('BAD:', msg);
    bad++;
  }
}

for (const seed of seeds) {
  console.log(`=== Checking seed ${seed} ===`);
  const Wd = new World(seed, { x0: MAP_X0, x1: MAP_X1, z0: MAP_Z0, z1: MAP_Z1 }, 3.5, YARD);

  // 1. Continuous climate(x, z) -> { E, T, M } existence & coherence
  check(typeof Wd.climate === 'function', `seed ${seed}: World.climate missing`);
  check(typeof Wd.snowProb === 'function', `seed ${seed}: World.snowProb missing`);
  check(typeof Wd.yardDist === 'function', `seed ${seed}: World.yardDist missing`);

  const mtnB = Wd.biomes[B.MOUNTAIN];
  const desB = Wd.biomes[B.DESERT];
  const jngB = Wd.biomes[B.JUNGLE];
  const swpB = Wd.biomes[B.SWAMP];

  const clMtn = { ...Wd.climate(mtnB.x, mtnB.z) };
  const clDes = { ...Wd.climate(desB.x, desB.z) };
  const clJng = { ...Wd.climate(jngB.x, jngB.z) };
  const clSwp = { ...Wd.climate(swpB.x, swpB.z) };

  check(
    Number.isFinite(clMtn.E) && Number.isFinite(clMtn.T) && Number.isFinite(clMtn.M),
    `seed ${seed}: non-finite climate at mountain`
  );
  check(clMtn.T < clDes.T - 0.15, `seed ${seed}: mountain T (${clMtn.T.toFixed(2)}) not cooler than desert T (${clDes.T.toFixed(2)})`);
  check(clMtn.T < clJng.T - 0.15, `seed ${seed}: mountain T (${clMtn.T.toFixed(2)}) not cooler than jungle T (${clJng.T.toFixed(2)})`);
  check(clDes.M < clSwp.M - 0.25, `seed ${seed}: desert M (${clDes.M.toFixed(2)}) not drier than swamp M (${clSwp.M.toFixed(2)})`);
  check(clDes.M < clJng.M - 0.20, `seed ${seed}: desert M (${clDes.M.toFixed(2)}) not drier than jungle M (${clJng.M.toFixed(2)})`);
  console.log(`ok  climate poles: mtn(T=${clMtn.T.toFixed(2)},M=${clMtn.M.toFixed(2)}), des(T=${clDes.T.toFixed(2)},M=${clDes.M.toFixed(2)}), swp(T=${clSwp.T.toFixed(2)},M=${clSwp.M.toFixed(2)}), jng(T=${clJng.T.toFixed(2)},M=${clJng.M.toFixed(2)})`);

  // 2. Full-map coherence: zero Desert bordering Swamp, zero Snow/Mountain bordering Jungle,
  //    continuous T/M without step jumps, and valid sample() wet <= GROUND[g].mMax
  let desertSwampOverlap = 0;
  let snowJungleOverlap = 0;
  let badSample = 0;
  let badClimateRange = 0;
  let maxStepT = 0;
  let maxStepM = 0;
  const prevRowT = new Float64Array(193);
  const prevRowM = new Float64Array(193);
  const w = new Float64Array(8);
  const o = {};

  for (let zi = 0; zi <= 176; zi++) {
    const z = MAP_Z0 + zi;
    let prevT = 0, prevM = 0;
    for (let xi = 0; xi <= 192; xi++) {
      const x = MAP_X0 + xi;
      const cl = Wd.climate(x, z);
      if (!(cl.T >= 0 && cl.T <= 1 && cl.M >= 0 && cl.M <= 1 && Number.isFinite(cl.E))) badClimateRange++;
      if (xi > 0) {
        maxStepT = Math.max(maxStepT, Math.abs(cl.T - prevT));
        maxStepM = Math.max(maxStepM, Math.abs(cl.M - prevM));
      }
      if (zi > 0) {
        maxStepT = Math.max(maxStepT, Math.abs(cl.T - prevRowT[xi]));
        maxStepM = Math.max(maxStepM, Math.abs(cl.M - prevRowM[xi]));
      }
      prevT = cl.T; prevM = cl.M;
      prevRowT[xi] = cl.T; prevRowM[xi] = cl.M;

      Wd.weights(x, z, w);
      if (w[B.DESERT] > 0.02 && w[B.SWAMP] > 0.02) desertSwampOverlap++;
      if (w[B.MOUNTAIN] > 0.02 && w[B.JUNGLE] > 0.02) snowJungleOverlap++;

      Wd.sample(x, z, o, 0);
      const gMax = (GROUND[o.g] && GROUND[o.g].mMax) ?? 1;
      if (!(o.g >= 0 && o.g <= 10) || !(o.u >= 0 && o.u <= 10) || !Number.isFinite(o.h) || o.wet < -1e-9 || o.wet > gMax + 1e-6) {
        badSample++;
      }
    }
  }
  check(badClimateRange === 0, `seed ${seed}: ${badClimateRange} out-of-range climate samples`);
  check(desertSwampOverlap === 0, `seed ${seed}: Desert & Swamp overlapped at ${desertSwampOverlap} points`);
  check(snowJungleOverlap === 0, `seed ${seed}: Mountain/Snow & Jungle overlapped at ${snowJungleOverlap} points`);
  check(badSample === 0, `seed ${seed}: ${badSample} invalid sample() ground/moisture results`);
  check(maxStepT < 0.16 && maxStepM < 0.18, `seed ${seed}: climate jump too steep (maxStepT=${maxStepT.toFixed(3)}, maxStepM=${maxStepM.toFixed(3)})`);
  console.log(`ok  map coherence: desertSwamp=${desertSwampOverlap}, snowJungle=${snowJungleOverlap}, maxStepT=${maxStepT.toFixed(3)}, maxStepM=${maxStepM.toFixed(3)}`);

  // 3. Radial transects from yard to biomes (offset slightly off the dirt tracks):
  //    smooth moisture/elevation & multi-metre mixed ecotones
  const targets = [
    ['desert', desB.x, desB.z + 14, [G.GRASS, G.SOIL, G.CLAY, G.SAND]],
    ['canyon', Wd.biomes[B.CANYON].x - 10, Wd.biomes[B.CANYON].z + 14, [G.GRASS, G.SOIL, G.CLAY, G.GRAVEL, G.RED]],
    ['swamp', swpB.x + 8, swpB.z + 4, [G.GRASS, G.GREYCLAY, G.MUD, G.SOIL]],
    ['mountain', mtnB.x - 14, mtnB.z, [G.GRASS, G.SOIL, G.GRAVEL, G.SNOW]],
    ['beach', Wd.biomes[B.BEACH].x + 14, Wd.biomes[B.BEACH].z - 8, [G.GRASS, G.SOIL, G.SAND]],
  ];
  for (const [name, tx, tz, expectedPool] of targets) {
    const dist = Math.hypot(tx, tz);
    const ux = tx / dist, uz = tz / dist;
    let ecotoneSamples = 0;
    let prevWet = null;
    let maxWetJump = 0;
    let prevLandH = null;
    let maxBaseSlope = 0;
    const seenKinds = new Set();
    const bIdx = B[name.toUpperCase()];

    for (let r = YARD + 3; r <= dist; r += 0.5) {
      const x = ux * r, z = uz * r;
      Wd.weights(x, z, w);
      Wd.sample(x, z, o, 0);
      if (w[bIdx] >= 0.05 && w[bIdx] <= 0.90) {
        ecotoneSamples++;
        if (o.track > 3.5) seenKinds.add(o.g);
      }
      // Track smooth moisture continuity away from river/lake water edge
      if (!o.water && o.river > 5 && o.track > 4) {
        if (prevWet !== null) maxWetJump = Math.max(maxWetJump, Math.abs(o.wet - prevWet));
        prevWet = o.wet;
      } else {
        prevWet = null;
      }
      // Non-mesa, non-peak base terrain continuity
      if (name !== 'canyon' && name !== 'mountain') {
        const lh = Wd.land(x, z);
        if (prevLandH !== null) maxBaseSlope = Math.max(maxBaseSlope, Math.abs(lh - prevLandH));
        prevLandH = lh;
      }
    }
    const ecotoneMetres = ecotoneSamples * 0.5;
    const poolHits = expectedPool.filter((k) => seenKinds.has(k)).length;
    check(ecotoneMetres >= 10, `seed ${seed} ${name}: ecotone belt too narrow (${ecotoneMetres.toFixed(1)} m)`);
    check(seenKinds.size >= 2 && poolHits >= 2, `seed ${seed} ${name}: ecotone lacks mixed materials (seen=${[...seenKinds].join(',')})`);
    check(maxWetJump < 0.25, `seed ${seed} ${name}: moisture cliff along dry transect (maxWetJump=${maxWetJump.toFixed(3)})`);
    if (name !== 'canyon' && name !== 'mountain') {
      check(maxBaseSlope < 0.65, `seed ${seed} ${name}: elevation step-function cliff (maxBaseDelta=${maxBaseSlope.toFixed(3)} per 0.5m)`);
    }
    console.log(`ok  transect ${name}: ecotone=${ecotoneMetres.toFixed(1)}m, kinds=[${[...seenKinds].map((k) => GROUND[k].name).join(', ')}], maxWetJump=${maxWetJump.toFixed(3)}`);
  }

  // 4. Super-ellipse yard shape check (not an axis-aligned square Math.max(|x|, |z|))
  const dAxis = Wd.yardDist(YARD, 0);
  const dDiag = Wd.yardDist(YARD, YARD);
  check(dDiag > dAxis + 1.5, `seed ${seed}: yardDist appears square (dAxis=${dAxis.toFixed(2)}, dDiag=${dDiag.toFixed(2)})`);
  console.log(`ok  yard squircle: yardDist(${YARD},0)=${dAxis.toFixed(2)}, yardDist(${YARD},${YARD})=${dDiag.toFixed(2)}`);

  // 5. Summer & Winter ChunkStore validation
  for (const sName of ['summer', 'winter']) {
    season.now = sName;
    const st = new ChunkStore(seed);
    const totalCells = LX * LZ;
    let badK = 0, badU = 0, badM = 0, badMMax = 0, badNaN = 0;
    let greyClayCount = 0, redClayCount = 0, snowCount = 0;
    let snowJungleNear = 0, desertSwampNear = 0;

    for (let r = 0; r < LZ; r++) for (let q = 0; q < LX; q++) {
      const c = r * LX + q;
      const k = st.K[c], u = st.U[c], m = st.M[c];
      if (!(k >= 0 && k <= 10 && GROUND[k])) badK++;
      if (!(u >= 0 && u <= 10 && GROUND[u])) badU++;
      if (!(m >= 0 && m <= 255)) badM++;
      if (k === G.GREYCLAY || u === G.GREYCLAY) greyClayCount++;
      if (k === G.CLAY || u === G.CLAY) redClayCount++;
      if (k === G.SNOW) snowCount++;

      const xc = MAP_X0 + (q + 0.5) * CS, zc = MAP_Z0 + (r + 0.5) * CS;
      if (!st.Wm[c] && !(st.geo && st.geo.near(xc, zc))) {
        const gMaxByte = Math.min(255, Math.round((((GROUND[k] && GROUND[k].mMax) ?? 1) * 255)) + 1);
        if (m > gMaxByte) badMMax++;
      }
      if (sName === 'winter' && k === G.SNOW) {
        Wd.weights(xc, zc, w);
        if (w[B.JUNGLE] > 0.10) snowJungleNear++;
      }
      Wd.weights(xc, zc, w);
      if (w[B.DESERT] > 0.35) {
        // Verify adjacent cells are never Swamp-dominated
        for (const [dq, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const qq = q + dq, rr = r + dr;
          if (qq < 0 || rr < 0 || qq >= LX || rr >= LZ) continue;
          const wn = Wd.weights(MAP_X0 + (qq + 0.5) * CS, MAP_Z0 + (rr + 0.5) * CS);
          if (wn[B.SWAMP] > 0.35) desertSwampNear++;
        }
      }
    }
    for (let i = 0; i < st.H.length; i++) if (!Number.isFinite(st.H[i]) || !Number.isFinite(st.R[i])) badNaN++;

    check(badK === 0, `seed ${seed} ${sName}: ${badK} invalid K cells`);
    check(badU === 0, `seed ${seed} ${sName}: ${badU} invalid U cells`);
    check(badM === 0, `seed ${seed} ${sName}: ${badM} out-of-range M cells`);
    check(badMMax === 0, `seed ${seed} ${sName}: ${badMMax} dry cells exceed GROUND[g].mMax`);
    check(badNaN === 0, `seed ${seed} ${sName}: ${badNaN} NaN heights/rocks`);
    check(greyClayCount > 100, `seed ${seed} ${sName}: expected NC Grey Clay in lowland, found ${greyClayCount}`);
    check(redClayCount > 100, `seed ${seed} ${sName}: expected NC Red Clay in piedmont/canyon, found ${redClayCount}`);
    check(snowJungleNear === 0, `seed ${seed} ${sName}: snow touched jungle (${snowJungleNear} cells)`);
    check(desertSwampNear === 0, `seed ${seed} ${sName}: desert cell bordered swamp (${desertSwampNear} pairs)`);

    // Check fine-chunk fillInto across representative chunks (yard, mountain, desert, swamp)
    const A = {
      h: new Float32Array(FINE * FINE), m: new Float32Array(FINE * FINE),
      mat: new Uint8Array(FINE * FINE), under: new Uint8Array(FINE * FINE),
      pack: new Uint8Array(FINE * FINE), top: new Float32Array(FINE * FINE),
      w: new Float32Array(FINE * FINE), rock: new Float32Array(FINE * FINE),
      shore: new Uint8Array(FINE * FINE), fresh: new Uint8Array(FINE * FINE),
    };
    let badFine = 0;
    for (const [cx, cz] of [[6, 5], [4, 1], [10, 5], [5, 9]]) {
      st.fillInto(cx, cz, A, FINE, 0);
      for (let i = 0; i < FINE * FINE; i++) {
        if (!(A.mat[i] >= 0 && A.mat[i] <= 10) || !(A.under[i] >= 0 && A.under[i] <= 10)) badFine++;
        if (!Number.isFinite(A.h[i]) || A.m[i] < 0 || A.m[i] > 1.0001) badFine++;
      }
    }
    check(badFine === 0, `seed ${seed} ${sName}: ${badFine} invalid fine cells from fillInto`);

    if (sName === 'winter') {
      // Check winter snowline feathers gradually along N->S transect across non-rock, non-water land
      const bands = [];
      for (let z0 = -50; z0 <= 50; z0 += 10) {
        let tot = 0, sn = 0;
        for (let r = 0; r < LZ; r++) {
          const zc = MAP_Z0 + (r + 0.5) * CS;
          if (zc < z0 || zc >= z0 + 10) continue;
          for (let q = 0; q < LX; q++) {
            const xc = MAP_X0 + (q + 0.5) * CS;
            if (xc < -50 || xc > 10) continue;
            if (Wd.yardDist(xc, zc) < YARD + 4) continue;
            const c = r * LX + q, k = st.K[c];
            if (k === G.ROCK || k === G.RED || st.Wm[c]) continue;
            tot++;
            if (k === G.SNOW) sn++;
          }
        }
        bands.push(tot ? sn / tot : 0);
      }
      const midMixed = bands.filter((f) => f > 0.05 && f < 0.85).length;
      check(bands[0] > 0.65 && bands[bands.length - 1] < 0.15, `seed ${seed} winter: snow gradient out of bounds (${bands.map((b) => b.toFixed(2)).join(',')})`);
      check(midMixed >= 2, `seed ${seed} winter: snowline lacks multi-band feathered transition (${bands.map((b) => b.toFixed(2)).join(',')})`);

      // Check organic yard snow apron (core is clear, outer north apron has feathered snow drifts)
      let coreSnow = 0, apronTotal = 0, apronSnow = 0;
      for (let r = 0; r < LZ; r++) for (let q = 0; q < LX; q++) {
        const xc = MAP_X0 + (q + 0.5) * CS, zc = MAP_Z0 + (r + 0.5) * CS;
        const yd = Wd.yardDist(xc, zc);
        if (yd < YARD - 1.5) { if (st.K[r * LX + q] === G.SNOW) coreSnow++; }
        else if (yd >= YARD + 1 && yd <= YARD + 7 && zc < -4) {
          apronTotal++;
          if (st.K[r * LX + q] === G.SNOW) apronSnow++;
        }
      }
      const apronFrac = apronTotal ? apronSnow / apronTotal : 0;
      check(coreSnow === 0, `seed ${seed} winter: snow leaked inside core yard (${coreSnow} cells)`);
      check(apronFrac > 0.10 && apronFrac < 0.90, `seed ${seed} winter: yard apron snow not feathered (${apronFrac.toFixed(2)})`);
      console.log(`ok  winter snowline bands: [${bands.map((b) => b.toFixed(2)).join(', ')}], apronSnow=${apronFrac.toFixed(2)}`);
    } else {
      console.log(`ok  summer store: ${totalCells} cells valid, snow=${snowCount}, redClay=${redClayCount}, greyClay=${greyClayCount}`);
    }
  }
}

season.now = 'summer';
console.log(bad ? `FAIL ${bad}` : 'OK');
process.exit(bad ? 1 : 0);
