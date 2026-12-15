// The Nature Preserve's land, made from a fixed seed (the same world every visit): heights, the rock under the loose
// ground, the kind of ground on top and under it, wetness, how packed it is, and where the water lies. chunks.js asks
// this for every coarse lattice point and cell once at the start; flora.js and the animals ask it where things grow.
//
// Layout (north is -z, east is +x), round the gravel yard in the middle:
//   north: a mountain range: three tall rocky peaks (bare rock faces, snowy tops) standing on a broad snowfield with a
//          clear snow line round it, and a gravel scree apron below that down to the meadow
//   north east: red rock canyon (flat topped mesas with sheer walls, a rubble floor the track runs along)
//   east: desert dunes        south east: lake with a sandy beach        south: swamp (mud and puddles)
//   south west: jungle        west: forest        round the yard: meadow
//   a river from a pond at the mountain's foot, past the forest and the meadow, through the swamp into the lake
// Dirt tracks run from the yard out to every area, with a gentle slope all the way and shallow fords where they cross
// the river. Every bit of water (river, lake, pond, swamp puddles) sits at one level, WATER_LEVEL, so the drawn water
// outside the sim window and the real sim water inside it always meet.
//
// Kinds of ground are indices into GROUND in sim.js: 0 sand, 1 soil, 2 gravel, 3 clay, 4 snow, 5 mud, 6 rock,
// 7 red rock, 8 grass.

export const G = { SAND: 0, SOIL: 1, GRAVEL: 2, CLAY: 3, SNOW: 4, MUD: 5, ROCK: 6, RED: 7, GRASS: 8 };
export const WATER_LEVEL = 2.95;      // the lake, the river, the pond and the puddles (the yard is at 3.5)
const L = WATER_LEVEL;

// ---------------- noise ----------------
function hash2(i, j, s) {
  let x = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export { hash2 };
export function vnoise(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z);
  let fx = x - i, fz = z - j;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;   // 0..1
}
function fbm(x, z, s) { return vnoise(x, z, s) * 0.6 + vnoise(x * 2.03, z * 2.03, s + 17) * 0.28 + vnoise(x * 4.1, z * 4.1, s + 29) * 0.12; }
export const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------- the areas ----------------
// x, z: the middle, r: how far it reaches (it is all this area well inside, blending into its neighbours at the rim)
export const BIOMES = [
  { name: 'meadow' },                                   // whatever is left, round the yard
  { name: 'forest', x: -62, z: 2, r: 44 },               // big enough to spill east of the river towards the yard
  { name: 'jungle', x: -62, z: 66, r: 32 },
  { name: 'mountain', x: -6, z: -63, r: 44 },
  { name: 'canyon', x: 62, z: -54, r: 34 },
  { name: 'desert', x: 76, z: 12, r: 30 },
  { name: 'beach', x: 48, z: 66, r: 30 },
  { name: 'swamp', x: 2, z: 76, r: 22 },
];
export const B = { MEADOW: 0, FOREST: 1, JUNGLE: 2, MOUNTAIN: 3, CANYON: 4, DESERT: 5, BEACH: 6, SWAMP: 7 };
const NB = BIOMES.length;

const LAKE = { x: 50, z: 68, rx: 22, rz: 15, depth: 1.3 };
const POND = { x: -22, z: -36, r: 4.6, depth: 0.55 };
const RIVER_HW = 2.4, RIVER_DEPTH = 0.36;
const VALLEY = 2.6;   // the water's valleys reach up this far above the water, no higher (the mountain stays whole)

// The mountain range (heights above the yard). A broad snowfield (an oval, wider east to west) rises gently from the
// meadow, so machines can drive up onto it, and out of it stand three steep peaks with ridges running down them, the
// middle one the tallest. The snowfield is all snow above SNOW_UP (a clean line that only wobbles a little), with a
// gravel scree band just below it; the peaks are bare rock where steep, with snow caps above CAP_UP.
const MT = { x: -6, z: -62, sx: 1.5, rim: 38, mid: 16, apron: 4.4, top: 2.6 };
const PEAKS = [
  { x: -6, z: -70, sx: 1.15, r: 12.5, h: 30, k: 0.3 },   // the big one in the middle
  { x: -29, z: -66, sx: 1.1, r: 8.5, h: 18, k: 4.1 },    // west
  { x: 16, z: -69, sx: 1.1, r: 9.5, h: 21, k: 7.7 },     // east
];
const SNOW_UP = 3.4;   // the snow line, above the yard
const SCREE = 1.2;     // the gravel scree band just under the snow line
const CAP_UP = 18;     // above this even the steep rock wears snow (the peaks' caps)

// the river's course (smoothed into a curve below), from the pond at the mountain's foot to the lake
const RIVER_KEYS = [[-22, -36], [-27, -25], [-34, -13], [-37, 0], [-35, 13], [-29, 27], [-19, 41], [-7, 52], [5, 60], [18, 65], [30, 67], [42, 67]];
// the dirt tracks, from inside the yard out to each area (the last point is a flat turning pad)
const TRACK_KEYS = [
  { to: 'mountain', pts: [[0, -16], [0, -26], [-2, -34], [-3, -38]] },
  { to: 'canyon', pts: [[15, -15], [28, -28], [42, -40], [54, -50], [62, -58]] },
  { to: 'desert', pts: [[16, 2], [34, 4], [50, 8], [64, 10]] },
  { to: 'beach', pts: [[15, 15], [26, 28], [34, 40], [38, 48]] },
  { to: 'swamp', pts: [[2, 16], [2, 32], [1, 48], [2, 66]] },
  { to: 'jungle', pts: [[-15, 15], [-28, 30], [-42, 46], [-52, 56]] },
  { to: 'forest', pts: [[-16, 0], [-34, 1], [-50, 3], [-62, 4]] },
];
const TRACK_HW = 2.6, TRACK_FADE = 4.2, PAD_R = 5.5, MAX_GRADE = 0.13;

// a Catmull-Rom curve through key points, sampled about every `step` units
function curve(keys, step) {
  const out = [];
  for (let k = 0; k < keys.length - 1; k++) {
    const p0 = keys[Math.max(0, k - 1)], p1 = keys[k], p2 = keys[k + 1], p3 = keys[Math.min(keys.length - 1, k + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(keys[keys.length - 1].slice());
  return out;
}

// a polyline with a bounding box, for distance queries: { pts, box: [x0, z0, x1, z1], len: [length at each point] }
function line(pts, pad) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const len = [0];
  for (let k = 0; k < pts.length; k++) {
    const [x, z] = pts[k];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    if (k) len.push(len[k - 1] + Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]));
  }
  return { pts, box: [x0 - pad, z0 - pad, x1 + pad, z1 + pad], len };
}
// distance from (x, z) to a polyline and how far along it the nearest point is: [d, s]
function nearest(L_, x, z, out) {
  const b = L_.box;
  if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) { out[0] = 1e9; out[1] = 0; return out; }
  const P = L_.pts;
  let bd = 1e18, bs = 0;
  for (let k = 0; k < P.length - 1; k++) {
    const ax = P[k][0], az = P[k][1], dx = P[k + 1][0] - ax, dz = P[k + 1][1] - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez;
    if (d2 < bd) { bd = d2; bs = L_.len[k] + t * Math.sqrt(l2); }
  }
  out[0] = Math.sqrt(bd); out[1] = bs;
  return out;
}

export class World {
  // m: { x0, x1, z0, z1 } the map, base: the yard's ground level, yard: the yard's half size
  constructor(seed, m, base, yard) {
    this.seed = seed; this.map = m; this.base = base; this.yard = yard;
    this.water = L;
    this.biomes = BIOMES; this.lake = LAKE; this.pond = POND;
    this.river = line(curve(RIVER_KEYS, 2.5), RIVER_HW + 16);
    this._n = [0, 0];
    this._w = new Float64Array(NB);
    // the tracks, each with a height profile along it: the land's own height, smoothed and kept to a gentle grade,
    // starting level with the yard and ending on a flat pad
    this.tracks = TRACK_KEYS.map((t) => {
      const L_ = line(curve(t.pts, 1), TRACK_HW + TRACK_FADE + PAD_R + 2);
      L_.to = t.to;
      L_.end = t.pts[t.pts.length - 1];
      const P = L_.pts, n = P.length, raw = new Float64Array(n);
      for (let k = 0; k < n; k++) raw[k] = this.land(P[k][0], P[k][1]);
      const prof = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        let s = 0, c = 0;
        for (let q = Math.max(0, k - 7); q <= Math.min(n - 1, k + 7); q++) { s += raw[q]; c++; }
        prof[k] = s / c;
      }
      // the first few points are in the yard: level with it
      for (let k = 0; k < n; k++) if (Math.max(Math.abs(P[k][0]), Math.abs(P[k][1])) < yard) prof[k] = base;
      // no ford is dug deeper than the river's shallow crossing: the track dips no lower than the water near the river
      for (let k = 0; k < n; k++) { nearest(this.river, P[k][0], P[k][1], this._n); if (this._n[0] < RIVER_HW + 3) prof[k] = Math.max(prof[k], L + 0.05); }
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 1; k < n; k++) prof[k] = clamp(prof[k], prof[k - 1] - MAX_GRADE, prof[k - 1] + MAX_GRADE);
        for (let k = n - 2; k >= 0; k--) prof[k] = clamp(prof[k], prof[k + 1] - MAX_GRADE, prof[k + 1] + MAX_GRADE);
        for (let k = 0; k < n; k++) if (Math.max(Math.abs(P[k][0]), Math.abs(P[k][1])) < yard) prof[k] = base;
      }
      L_.prof = prof;
      return L_;
    });
    // the areas for the animals and the plants: each biome's middle and reach (the meadow: round the yard)
    this.areas = BIOMES.map((b, q) => (q === 0 ? { kind: 'meadow', x: 0, z: 0, r: 34 } : { kind: b.name, x: b.x, z: b.z, r: b.r }));
  }

  // how far (x, z) is from the river's middle line (ambience.js: the brook's sound)
  riverDist(x, z) { return nearest(this.river, x, z, this._n)[0]; }
  // how much each area (index B) a spot belongs to, into w (sums to 1)
  weights(x, z, w = this._w) {
    const s = this.seed;
    // a gentle warp, so the borders wander instead of being round
    const wx = x + (vnoise(x / 23, z / 23, s + 41) - 0.5) * 16, wz = z + (vnoise(x / 23, z / 23, s + 43) - 0.5) * 16;
    let sum = 0;
    for (let q = 1; q < NB; q++) {
      const b = BIOMES[q];
      const d = Math.hypot(wx - b.x, wz - b.z) / b.r;
      const v = 1 - smooth((d - 0.5) / 0.55);
      w[q] = v; sum += v;
    }
    w[0] = Math.max(0, 1 - sum);
    sum += w[0];
    for (let q = 0; q < NB; q++) w[q] /= sum;
    return w;
  }

  // the canyon's mesas: 0 on the floor, 1 on top (sheer walls between), with the track's way through kept clear
  mesa(x, z) {
    const s = this.seed;
    const n = fbm(x / 15, z / 15, s + 61);
    const p = smooth((n - 0.49) / 0.04) * 0.7 + smooth((n - 0.62) / 0.035) * 0.3;
    // the track runs along the canyon floor: no mesa within reach of it
    if (!this.tracks) return 0;   // (while the tracks are laid out: they run along the canyon floor)
    const t = this.trackNear(x, z, 9);
    return p * (1 - t);
  }
  // 1 on a track (or within `extra` of its edge), fading out beyond
  trackNear(x, z, extra) {
    let best = 0;
    for (const T of this.tracks) {
      nearest(T, x, z, this._n);
      const d = Math.min(this._n[0], Math.hypot(x - T.end[0], z - T.end[1]) - PAD_R + TRACK_HW);
      const v = 1 - smooth((d - TRACK_HW - extra * 0.4) / (extra * 0.6 + 0.01));
      if (v > best) best = v;
    }
    return best;
  }

  // each area's own height (above or below the yard's level) at (x, z)
  biomeHeight(q, x, z) {
    const s = this.seed;
    switch (q) {
      case B.MEADOW: return (fbm(x / 26, z / 26, s + 3) - 0.5) * 0.7 + (vnoise(x / 7, z / 7, s + 4) - 0.5) * 0.12;
      case B.FOREST: return 0.9 + (fbm(x / 19, z / 19, s + 5) - 0.5) * 2.6;
      case B.JUNGLE: return 0.7 + (fbm(x / 14, z / 14, s + 7) - 0.5) * 2.6;
      case B.MOUNTAIN: return this.mountain(x, z);
      case B.CANYON: return 0.25 + this.mesa(x, z) * 5.2 + (vnoise(x / 6, z / 6, s + 11) - 0.5) * 0.25;
      case B.DESERT: {
        const warp = vnoise(x / 21, z / 21, s + 13) * 5;
        const ph = (x * 0.8 + z * 0.6) / 5.2 + warp;
        const ridge = 0.5 + 0.5 * Math.sin(ph) + 0.18 * Math.sin(ph * 2 + 1.3);
        return 0.5 + 1.25 * ridge * (0.55 + 0.45 * vnoise(x / 17, z / 17, s + 14));
      }
      case B.BEACH: return 0.15 + (vnoise(x / 13, z / 13, s + 15) - 0.5) * 0.4;
      case B.SWAMP: return L - this.base + 0.22 + (vnoise(x / 6, z / 6, s + 16) - 0.5) * 0.1;
    }
    return 0;
  }

  // the mountain range's height above the yard at (x, z) (see MT and PEAKS). Also leaves in this._peak how far into
  // the nearest peak's foot the spot is (0 at the foot, 1 at the summit, below 0 outside), for the scree and rock
  mountain(x, z) {
    const s = this.seed;
    // the snowfield: a gentle apron up from the rim, then a gentle rise to the middle
    const d = Math.hypot((x - MT.x) / MT.sx, z - MT.z);
    const a = smooth((MT.rim - d) / (MT.rim - MT.mid));
    let h = MT.apron * a + MT.top * smooth((MT.mid - d) / 10) + (fbm(x / 12, z / 12, s + 9) - 0.5) * 0.8 * a;
    // the peaks: each a steep cone whose reach varies round it (by direction, so there is no seam), which makes spurs
    // and gullies run down from the summit; the tallest of them wins where they meet, so saddles lie between them
    let pk = 0, near = -9;
    for (const P of PEAKS) {
      const dx = (x - P.x) / P.sx, dz = z - P.z, r = Math.hypot(dx, dz) + 1e-6;
      const ux = dx / r, uz = dz / r;
      const reach = P.r * (0.74 + 0.4 * vnoise(ux * 1.7 + P.k, uz * 1.7 - P.k, s + 90) + 0.1 * vnoise(ux * 4 + P.k, uz * 4, s + 91));
      const t = 1 - r / reach;
      if (t > near) near = t;
      if (t <= 0) continue;
      // chunky faces: ridged noise cuts gullies, stronger toward the foot where the faces are tallest
      const rid = 1 - Math.abs(vnoise(x / 4.5, z / 4.5, s + 92) * 2 - 1);
      const v = P.h * Math.pow(t, 1.2) * (0.9 + 0.2 * rid) + (vnoise(x / 2.2, z / 2.2, s + 93) - 0.5) * 1.2 * smooth(t * 4);
      if (v > pk) pk = v;
    }
    this._peak = near;
    return h + pk;
  }

  // the land before the water and the tracks are cut into it (and the yard levelled)
  land(x, z) {
    const w = this.weights(x, z);
    let h = this.base;
    for (let q = 0; q < NB; q++) if (w[q] > 1e-4) h += w[q] * this.biomeHeight(q, x, z);
    // a soft rim of hills round the edge of the map
    const m = this.map, e = Math.min(x - m.x0, m.x1 - x, z - m.z0, m.z1 - z);
    if (e < 12) { const t = 1 - e / 12; h += 2.4 * t * t; }
    return h;
  }

  // how far outside the lake's shore (x, z) is, in world units (negative inside), and the depth fraction inside
  lakeAt(x, z) {
    const dx = (x - LAKE.x) / LAKE.rx, dz = (z - LAKE.z) / LAKE.rz, th = Math.atan2(dz, dx);
    const d = Math.hypot(dx, dz) / (1 + 0.08 * Math.sin(3 * th + 1) + 0.05 * Math.sin(5 * th + 2));
    return d;
  }

  // Everything at a spot. out: { h, rock, g, u, wet, shore, pack, water, b (main area), track, river }
  // slope: how steep the land is there (for snow and bare rock); heightOnly: stop once out.h is known
  sample(x, z, out, slope = 0, heightOnly = false) {
    const base = this.base, s = this.seed, w = this.weights(x, z);
    this._peak = -9;   // (the mountain's height sets it, where the mountain reaches)
    let h = this.base;
    for (let q = 0; q < NB; q++) if (w[q] > 1e-4) h += w[q] * this.biomeHeight(q, x, z);
    const m = this.map, e = Math.min(x - m.x0, m.x1 - x, z - m.z0, m.z1 - z);
    if (e < 12) { const t = 1 - e / 12; h += 2.4 * t * t; }

    // the tracks: the land eased toward each track's gentle profile
    let tr = 0, trH = h, trD = 1e9;
    for (const T of this.tracks) {
      nearest(T, x, z, this._n);
      let d = this._n[0], sAlong = this._n[1];
      const dp = Math.hypot(x - T.end[0], z - T.end[1]);
      if (dp < PAD_R + TRACK_FADE && dp - PAD_R + TRACK_HW < d) { d = Math.max(0, dp - PAD_R + TRACK_HW); sAlong = T.len[T.len.length - 1]; }
      if (d >= TRACK_HW + TRACK_FADE) continue;
      const v = 1 - smooth((d - TRACK_HW) / TRACK_FADE);
      if (v > tr) {
        // the profile at the nearest point
        const Ls = T.len, P = T.prof;
        let k = 0;
        while (k < Ls.length - 2 && Ls[k + 1] < sAlong) k++;
        const f = Ls[k + 1] > Ls[k] ? clamp((sAlong - Ls[k]) / (Ls[k + 1] - Ls[k]), 0, 1) : 0;
        tr = v; trH = lerp(P[k], P[k + 1], f);
      }
      if (d < trD) trD = d;
    }
    if (tr > 0) h = lerp(h, trH, tr);

    // the water: the river (shallow fords where a track crosses), its pond, the lake, the swamp's puddles
    nearest(this.river, x, z, this._n);
    const dr = this._n[0], ford = 1 - smooth((trD - TRACK_HW) / 3);
    const rDepth = lerp(RIVER_DEPTH, 0.1, ford), hw = RIVER_HW * (1 + 0.15 * ford);
    const eb = dr - hw;   // past the water's edge: a low damp bank, then the valley side (no reach past VALLEY)
    const riverBed = eb < 0 ? L - rDepth * (1 - (dr / hw) * (dr / hw)) : L + 0.05 + (eb < 3 ? eb * 0.08 : 0.24 + (eb - 3) * 0.22);
    const dpd = Math.hypot(x - POND.x, z - POND.z);
    const pondBed = dpd < POND.r ? L - POND.depth * (1 - (dpd / POND.r) ** 2) : L + 0.05 + (dpd - POND.r) * 0.2;
    const ld = this.lakeAt(x, z), lr = (LAKE.rx + LAKE.rz) / 2;
    const lakeBed = ld < 1 ? L - LAKE.depth * (1 - ld * ld) : L + 0.04 + (ld - 1) * lr * 0.085;
    const dry = h;
    const cut = Math.min(riverBed, pondBed, lakeBed);
    if (cut < h) h = cut + (h - cut) * smooth((cut - L - VALLEY) / 2);
    // the swamp: low flat mud, standing puddles in the hollows
    const ws = w[B.SWAMP];
    let puddle = 0;
    if (ws > 0.05) {
      const pn = fbm(x / 9, z / 9, s + 71);
      puddle = smooth((pn - 0.52) / 0.16);
      const target = L + 0.14 + (vnoise(x / 5, z / 5, s + 72) - 0.5) * 0.08 - 0.32 * puddle;
      h = lerp(h, Math.min(h, target), smooth(ws * 1.6));
    }
    // the yard: dead level
    const yd = 1 - smooth((Math.max(Math.abs(x), Math.abs(z)) - this.yard) / 6);
    h = h + (base - h) * yd;
    h = Math.max(1.2, h);
    out.h = h;
    if (heightOnly) return out;

    // ---- the ground ----
    let b = 0, bw = 0;
    for (let q = 0; q < NB; q++) if (w[q] > bw) { bw = w[q]; b = q; }
    out.b = b; out.track = trD; out.river = dr;
    out.water = h < L - 0.002;
    let g = G.GRASS, u = G.SOIL, wet = 0.08, shore = 0, pack = 128, depth = 8;   // depth: loose ground over the rock
    const rag = (vnoise(x / 3, z / 3, s + 81) - 0.5);   // ragged borders
    const lakeOut = (ld - 1) * lr;                       // world units from the lake shore (negative in it)
    if (yd > 0.5 + rag * 0.3) { g = G.GRAVEL; u = G.GRAVEL; wet = 0; pack = 190; }
    else if (out.water) {
      wet = 1; shore = 255;
      if (dr < hw + 0.5) { g = G.GRAVEL; u = G.GRAVEL; }
      else if (ld < 1.02) { g = G.SAND; u = G.SAND; }
      else if (dpd < POND.r + 0.5) { g = G.GRAVEL; u = G.GRAVEL; }
      else { g = G.MUD; u = G.MUD; }
    } else if (trD < TRACK_HW - 0.3 + rag * 1.2) { g = G.SOIL; u = G.SOIL; pack = 215; wet = 0.05; }
    else if (lakeOut < 7 + rag * 3) {
      g = G.SAND; u = G.SAND; wet = 0.85 * (1 - smooth(lakeOut / 3.2)); pack = 140;
      if (wet > 0.04) shore = Math.round(wet * 254);
    } else if (dr < hw + 1.4 + rag) {
      g = dr < hw + 0.7 ? G.SAND : G.SOIL; u = G.SOIL; wet = 0.55 * (1 - smooth((dr - hw) / 1.6)); shore = Math.round(wet * 254);
    } else if (dpd < POND.r + 1.6 + rag) { g = G.GRAVEL; u = G.GRAVEL; wet = 0.3; }
    else if (slope > 0.55 + rag * 0.1 && Math.max(w[B.MOUNTAIN], w[B.CANYON]) > 0.02) {
      // a steep face near the mountain or the canyon is bare rock, whichever area it leans to; the mountain's highest
      // faces wear a snow cap, held like the rock it lies on (too steep to drive or slide)
      g = u = w[B.CANYON] > w[B.MOUNTAIN] ? G.RED : dry - base > CAP_UP + rag * 4 ? G.SNOW : G.ROCK; depth = 0; wet = 0;
    } else {
      switch (b) {
        case B.MEADOW:
          if (vnoise(x / 4, z / 4, s + 82) > 0.86) { g = G.SOIL; u = G.SOIL; }
          break;
        case B.FOREST:
          wet = 0.2;
          if (vnoise(x / 3.5, z / 3.5, s + 83) > 0.8) { g = G.SOIL; u = G.SOIL; }
          break;
        case B.JUNGLE:
          wet = 0.45;
          if (vnoise(x / 3, z / 3, s + 84) > 0.74) { g = G.SOIL; u = G.SOIL; }
          break;
        case B.MOUNTAIN: {
          // the snow line: one clean edge round the snowfield that only wobbles gently (no speckled border), deep snow
          // over the rock above it, a band of gravel scree below it, then the meadow's grass with a few gravel fans
          const up = dry - base, line = SNOW_UP + (vnoise(x / 11, z / 11, s + 87) - 0.5) * 1.4;
          if (slope > 0.62 + rag * 0.2) { g = G.ROCK; u = G.ROCK; depth = 0; }
          else if (up > line) {
            g = G.SNOW; u = G.ROCK; depth = 1; wet = 0.1;
            // grey scree fans spill onto the snow at the foot of the peaks' faces
            if (this._peak > -0.14 && vnoise(x / 2.6, z / 2.6, s + 88) > 0.56) { g = G.GRAVEL; depth = 0.6; wet = 0; }
          } else if (up > line - SCREE + rag * 0.5) { g = G.GRAVEL; u = G.ROCK; depth = 0.6; wet = 0; }
          else if (vnoise(x / 5, z / 5, s + 89) > 0.74) { g = G.GRAVEL; u = G.SOIL; depth = 2; }
          else { g = G.GRASS; u = G.SOIL; depth = 2; }
          break;
        }
        case B.CANYON: {
          const ms = this.mesa(x, z);
          if (ms > 0.015 || slope > 0.45) { g = G.RED; u = G.RED; depth = 0; }
          else if (vnoise(x / 5, z / 5, s + 85) > 0.68) { g = G.SAND; u = G.RED; depth = 0.4; }
          else { g = G.RED; u = G.RED; depth = 0.45; }
          wet = 0;
          break;
        }
        case B.DESERT: g = G.SAND; u = G.SAND; wet = 0; break;
        case B.BEACH: if (lakeOut < 13 + rag * 4) { g = G.SAND; u = G.SAND; wet = 0.04; } break;
        case B.SWAMP:
          wet = 0.8; shore = Math.round(0.7 * 254);
          if (puddle < 0.05 && vnoise(x / 3, z / 3, s + 86) > 0.7) { g = G.GRASS; u = G.MUD; }
          else { g = G.MUD; u = G.MUD; }
          break;
      }
    }
    // a rock layer under the mountain and the canyon (rock holds any slope; loose ground on top slumps as usual)
    const wr = Math.max(w[B.MOUNTAIN], w[B.CANYON]);
    out.rock = depth === 0 ? h : Math.max(0, h - lerp(8, depth, smooth(wr * 1.8)));
    out.g = g; out.u = u; out.wet = wet; out.shore = shore; out.pack = pack;
    return out;
  }
}
