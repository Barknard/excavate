// The Nature Preserve's ground, kept for the whole map: a coarse height grid (0.5 units a cell) that always exists,
// the kind of ground and its wetness per coarse cell, and the full 0.125 unit detail of every chunk that has been
// played on (dug, driven over, poured on). Chunks never played on are rebuilt from the coarse grid when needed, so
// the same seed always gives the same world. Stage 1 ground is placeholder: gentle rolling land, a flat gravel yard
// in the middle and rough height zones where the biomes will go (see nature-preserve-plan.md).
//
// Map: x from -96 to 96, z from -80 to 96 (192 x 176 units), cut into 16 x 16 unit chunks (12 x 11 of them).
// The yard sits round the world's middle (0, 0), which is a chunk corner, so a 64 x 64 sim window centred on the
// yard lines up with whole chunks. North is -z, east is +x.

export const CHUNK = 16;              // world units a chunk
export const FINE = 128;              // fine cells a chunk side (0.125 units, the sandbox's own cell)
export const CS = 0.5;                // coarse cell (world units)
export const CN = CHUNK / CS;         // coarse cells a chunk side (32)
export const MAP_X0 = -96, MAP_Z0 = -80, NCX = 12, NCZ = 11;
export const MAP_X1 = MAP_X0 + NCX * CHUNK, MAP_Z1 = MAP_Z0 + NCZ * CHUNK;
export const LX = NCX * CN, LZ = NCZ * CN;   // coarse cells across the map (384 x 352)
export const BASE = 3.5;              // the ground level of the yard (the sandbox's fresh sand depth)
export const YARD = 20;               // the gravel yard: a square this far each way from (0, 0)
export const PACK_MID = 128;
const SUB = FINE / CN;                // fine cells a coarse cell side (4)

// ---------------- the placeholder world (a smooth function of x, z) ----------------
function hash2(i, j, s) {
  let x = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z);
  let fx = x - i, fz = z - j;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;   // 0..1
}
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// a soft round hill (or hollow) of height 1 in the middle, 0 at radius r: a cosine, so its steepest slope is pi/(2r)
const bump = (d, r) => (d >= r ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / r));

// the rough height zones, where stage 2's biomes go. g: kind of ground (0 sand, 1 soil, 2 gravel, 3 clay),
// lift: height at the middle, rough: how lumpy, wet: how damp the ground is
export const ZONES = [
  { name: 'mountain', x: -10, z: -56, r: 30, lift: 7.0, rough: 0.9, g: 2, wet: 0 },
  { name: 'canyon', x: 56, z: -50, r: 24, lift: 3.6, rough: 1.1, g: 3, wet: 0 },
  { name: 'desert', x: 70, z: 8, r: 24, lift: 1.0, rough: 0.5, g: 0, wet: 0, dunes: 1 },
  { name: 'lake', x: 52, z: 64, r: 24, lift: -1.4, rough: 0.15, g: 0, wet: 0.45 },
  { name: 'swamp', x: 0, z: 70, r: 22, lift: -0.6, rough: 0.25, g: 1, wet: 0.7 },
  { name: 'jungle', x: -56, z: 60, r: 24, lift: 1.6, rough: 0.7, g: 1, wet: 0.25 },
  { name: 'forest', x: -68, z: 4, r: 24, lift: 2.0, rough: 0.6, g: 1, wet: 0.05 },
];
const MEADOW_G = 1;

function zoneWeights(x, z, out) {
  for (let q = 0; q < ZONES.length; q++) {
    const Z = ZONES[q];
    out[q] = bump(Math.hypot(x - Z.x, z - Z.z), Z.r);
  }
  return out;
}
const _w = new Float64Array(ZONES.length);

// how far (x, z) is inside the yard: 1 well inside, 0 outside, a soft rim between
function yardness(x, z) { return 1 - smooth((Math.max(Math.abs(x), Math.abs(z)) - YARD) / 6); }

export function worldHeight(x, z, seed) {
  // gentle rolling land everywhere
  let h = BASE + (vnoise(x / 23, z / 23, seed) - 0.5) * 1.3 + (vnoise(x / 9, z / 9, seed + 1) - 0.5) * 0.35;
  zoneWeights(x, z, _w);
  for (let q = 0; q < ZONES.length; q++) {
    const f = _w[q];
    if (f <= 0) continue;
    const Z = ZONES[q];
    let lumps = (vnoise(x / 7, z / 7, seed + 3 + q) - 0.5) * Z.rough;
    if (Z.dunes) lumps += Math.sin(x * 0.33 + Math.sin(z * 0.12) * 2.2) * 0.45;   // long soft dune ridges
    h += f * (Z.lift + lumps * 1.4);
  }
  // a soft rim of hills round the edge of the map
  const e = Math.min(x - MAP_X0, MAP_X1 - x, z - MAP_Z0, MAP_Z1 - z);
  if (e < 12) { const t = 1 - e / 12; h += 2.4 * t * t; }
  // the yard: dead level
  const y = yardness(x, z);
  h = h + (BASE - h) * y;
  return Math.max(1.2, h);
}

// kind of ground and wetness (0..1) at (x, z)
export function worldGround(x, z, seed, out) {
  if (yardness(x, z) > 0.5 + (hash2(Math.floor(x * 2), Math.floor(z * 2), seed + 9) - 0.5) * 0.3) { out.g = 2; out.wet = 0; return out; }
  zoneWeights(x, z, _w);
  let best = -1, bw = 0.3 + (vnoise(x / 3, z / 3, seed + 11) - 0.5) * 0.2;   // ragged borders
  for (let q = 0; q < ZONES.length; q++) if (_w[q] > bw) { bw = _w[q]; best = q; }
  if (best < 0) { out.g = MEADOW_G; out.wet = 0.02; return out; }
  const Z = ZONES[best];
  out.g = Z.g; out.wet = Z.wet * smooth(bw * 1.6);
  return out;
}

// Catmull-Rom weights for the four fine cells inside a coarse cell (fractions 1/8, 3/8, 5/8, 7/8)
const CRW = [];
for (let s = 0; s < SUB; s++) {
  const t = (s + 0.5) / SUB;
  const t2 = t * t, t3 = t2 * t;
  CRW.push([-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2]);
}

export class ChunkStore {
  constructor(seed = 7) {
    this.seed = seed;
    // coarse lattice: heights at the corners of the coarse cells ((LX+1) x (LZ+1)); kind and wetness per cell
    this.W = LX + 1;
    this.H = new Float32Array((LX + 1) * (LZ + 1));
    this.K = new Uint8Array(LX * LZ);
    this.M = new Uint8Array(LX * LZ);
    this.fine = new Map();       // chunk index -> saved detail (only chunks that were played on)
    this.version = new Uint32Array(NCX * NCZ);   // bumps when a chunk's coarse ground changes (far meshes redraw)
    const g = { g: 0, wet: 0 };
    let top = 0;
    for (let r = 0; r <= LZ; r++) for (let q = 0; q <= LX; q++) {
      const v = worldHeight(MAP_X0 + q * CS, MAP_Z0 + r * CS, seed);
      this.H[r * this.W + q] = v;
      if (v > top) top = v;
    }
    for (let r = 0; r < LZ; r++) for (let q = 0; q < LX; q++) {
      worldGround(MAP_X0 + (q + 0.5) * CS, MAP_Z0 + (r + 0.5) * CS, seed, g);
      this.K[r * LX + q] = g.g; this.M[r * LX + q] = Math.round(g.wet * 255);
    }
    this.top = top;
  }

  static chunkOf(x, z) { return [Math.floor((x - MAP_X0) / CHUNK), Math.floor((z - MAP_Z0) / CHUNK)]; }
  static inMap(x, z) { return x >= MAP_X0 && x <= MAP_X1 && z >= MAP_Z0 && z <= MAP_Z1; }

  // bilinear coarse height at world (x, z) (clamped to the map)
  heightAt(x, z) {
    let u = (x - MAP_X0) / CS, v = (z - MAP_Z0) / CS;
    u = u < 0 ? 0 : u > LX - 1e-6 ? LX - 1e-6 : u;
    v = v < 0 ? 0 : v > LZ - 1e-6 ? LZ - 1e-6 : v;
    const q = Math.floor(u), r = Math.floor(v), a = u - q, b = v - r, W = this.W, k = r * W + q, H = this.H;
    return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + W] * (1 - a) + H[k + W + 1] * a) * b;
  }
  kindAt(x, z) {
    const q = Math.min(LX - 1, Math.max(0, Math.floor((x - MAP_X0) / CS))), r = Math.min(LZ - 1, Math.max(0, Math.floor((z - MAP_Z0) / CS)));
    return this.K[r * LX + q];
  }

  // A chunk's detail, written into sand-shaped arrays (row stride `n`, starting at cell `o`): the saved detail if the
  // chunk was played on, otherwise rebuilt from the coarse grid (smooth heights, kinds with slightly ragged borders).
  // Returns true when the chunk brings water with it.
  fillInto(cx, cz, A, n, o) {
    const saved = this.fine.get(cz * NCX + cx);
    if (saved) {
      for (let j = 0; j < FINE; j++) {
        const s = j * FINE, d = o + j * n;
        A.h.set(saved.h.subarray(s, s + FINE), d); A.m.set(saved.m.subarray(s, s + FINE), d);
        A.mat.set(saved.mat.subarray(s, s + FINE), d); A.under.set(saved.under.subarray(s, s + FINE), d);
        A.pack.set(saved.pack.subarray(s, s + FINE), d);
        if (saved.top) A.top.set(saved.top.subarray(s, s + FINE), d); else A.top.fill(0, d, d + FINE);
        if (saved.w) A.w.set(saved.w.subarray(s, s + FINE), d); else A.w.fill(0, d, d + FINE);
        A.fresh.fill(0, d, d + FINE);
      }
      return !!saved.w;
    }
    const W = this.W, H = this.H, K = this.K, M = this.M, seed = this.seed;
    const q0 = cx * CN, r0 = cz * CN;
    const col = new Float64Array(4);
    for (let j = 0; j < FINE; j++) {
      const r = r0 + (j >> 2), wz = CRW[j & 3];
      const rr = [Math.max(0, r - 1), r, Math.min(LZ, r + 1), Math.min(LZ, r + 2)];
      const gj = cz * FINE + j;
      for (let i = 0; i < FINE; i++) {
        const q = q0 + (i >> 2), wx = CRW[i & 3];
        const qq0 = Math.max(0, q - 1), qq2 = Math.min(LX, q + 1), qq3 = Math.min(LX, q + 2);
        for (let a = 0; a < 4; a++) { const row = rr[a] * W; col[a] = H[row + qq0] * wx[0] + H[row + q] * wx[1] + H[row + qq2] * wx[2] + H[row + qq3] * wx[3]; }
        const k = o + j * n + i;
        A.h[k] = col[0] * wz[0] + col[1] * wz[1] + col[2] * wz[2] + col[3] * wz[3];
        // kind and wetness: the coarse cell's, nudged a cell or two at random so borders look ragged, not stepped
        const gi = cx * FINE + i, hj = hash2(gi, gj, seed + 21);
        const ji = ((hj * 5) | 0) - 2, jj = (((hj * 25) | 0) % 5) - 2;
        const cq = Math.min(LX - 1, Math.max(0, (gi + ji) >> 2)), cr = Math.min(LZ - 1, Math.max(0, (gj + jj) >> 2));
        const g = K[cr * LX + cq];
        A.mat[k] = g; A.under[k] = g;
        A.m[k] = M[(r >> 0) * LX + q] / 255;
        A.pack[k] = g === 2 ? 190 : PACK_MID;
      }
      const d = o + j * n;
      A.top.fill(0, d, d + FINE); A.w.fill(0, d, d + FINE); A.fresh.fill(0, d, d + FINE);
    }
    return false;
  }

  // keep a chunk's detail from sand-shaped arrays (it was played on), and refresh its coarse ground to match
  saveFrom(cx, cz, A, n, o) {
    const ci = cz * NCX + cx, N = FINE * FINE;
    let s = this.fine.get(ci);
    if (!s) { s = { h: new Float32Array(N), m: new Float32Array(N), mat: new Uint8Array(N), under: new Uint8Array(N), pack: new Uint8Array(N), top: null, w: null }; this.fine.set(ci, s); }
    let layered = false, wet = false;
    for (let j = 0; j < FINE; j++) {
      const d = j * FINE, a = o + j * n;
      s.h.set(A.h.subarray(a, a + FINE), d); s.m.set(A.m.subarray(a, a + FINE), d);
      s.mat.set(A.mat.subarray(a, a + FINE), d); s.under.set(A.under.subarray(a, a + FINE), d);
      s.pack.set(A.pack.subarray(a, a + FINE), d);
      for (let i = 0; i < FINE; i++) {
        const k = a + i;
        if (A.under[k] !== A.mat[k]) layered = true;
        if (A.w[k] > 0) wet = true;
        // a dusting of a new kind that never grew into a layer stays part of the height (it is already counted there)
      }
    }
    if (layered) { s.top = s.top || new Float32Array(N); for (let j = 0; j < FINE; j++) s.top.set(A.top.subarray(o + j * n, o + j * n + FINE), j * FINE); } else s.top = null;
    if (wet) { s.w = s.w || new Float32Array(N); for (let j = 0; j < FINE; j++) s.w.set(A.w.subarray(o + j * n, o + j * n + FINE), j * FINE); } else s.w = null;
    this.coarseFrom(cx, cz, A, n, o);
  }

  // the coarse ground of a chunk from its detail (sand-shaped arrays): corner heights from the fine cells round each
  // corner (inside this chunk), kind and wetness from the middle of each coarse cell
  coarseFrom(cx, cz, A, n, o) {
    const W = this.W, H = this.H, h = A.h;
    const q0 = cx * CN, r0 = cz * CN;
    for (let r = 0; r <= CN; r++) for (let q = 0; q <= CN; q++) {
      // the corner sits between fine cells 4q-1 and 4q (clamped to this chunk)
      const i0 = Math.max(0, q * SUB - 1), i1 = Math.min(FINE - 1, q * SUB), j0 = Math.max(0, r * SUB - 1), j1 = Math.min(FINE - 1, r * SUB);
      const a = o + j0 * n, b = o + j1 * n;
      H[(r0 + r) * W + q0 + q] = (h[a + i0] + h[a + i1] + h[b + i0] + h[b + i1]) * 0.25;
    }
    for (let r = 0; r < CN; r++) for (let q = 0; q < CN; q++) {
      const k = o + (r * SUB + 2) * n + q * SUB + 2, c = (r0 + r) * LX + q0 + q;
      this.K[c] = A.mat[k]; this.M[c] = Math.round(Math.min(1, A.m[k]) * 255);
    }
    this.version[cz * NCX + cx]++;
  }
}
