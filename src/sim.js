// Excavate sand world: a heightfield of sand with moisture and a thin layer of surface water.
// Pure JavaScript with typed arrays, no rendering, so it can be tested on its own.
//
// h[i]  sand depth above the sandbox floor (world units)
// m[i]  moisture 0..1 (dry .. soaked)
// w[i]  surface water depth (world units)
// vx[i], vz[i]  water flow velocity at the cell (world units per second, eased; 0 where dry or calm)
//
// Sand settles to a resting angle that depends on moisture: dry sand slumps,
// damp sand holds steep walls, sand under standing water turns to slurry and flows.
// Every edit moves sand rather than creating or deleting it, so mass is conserved.
//
// mat[i]  the kind of ground on top of the cell: 0 sand, 1 soil, 2 gravel, 3 clay (see GROUND below).
//         It travels with the stuff: a scoop reports what it cut (outMoist.mat), addMound(..., mat) lays it down,
//         slumps and water-carried sediment take it along.
// Two layers per cell: the top kind mat[i], top[i] thick, lies on under[i] (when under[i] === mat[i] the cell is one
// kind all the way down and top[i] is 0). Whatever lands on a cell covers it: a new kind piles up in fresh[i] (of
// kind freshMat[i]) until it is GROUND_LAYER thick, then becomes the top layer and the old top becomes what lies
// under. Digging takes the fresh dusting, then the top layer, then the kind underneath, and once the top layer is
// dug through the cell shows the kind under it again. So soil poured on sand is soil, and a hole through it is sand.

export const BLOCK = 16;

// The four kinds of ground. firm/grip are for the machines (see groundFeel); wetFirm/wetGrip when soaked.
// Angles are resting angles in degrees: dry, at the dampest (mPeak moisture), fully soaked, and under standing water.
// soak: how fast it drinks puddles; hold: how much water it takes to soak; drain: puddle depth that seeps straight
// through per (paced) second once wet; dryRate: how fast it dries in the air; erode: how easily running water lifts it.
// grain: size of its loose grains; col: terrain colours dry, damp, soaked; gcol: the same for loose grains and loads.
export const GROUND = [
  { name: 'sand', firm: 0.35, grip: 0.7, wetFirm: 0.45, wetGrip: 0.75,
    angDry: 38, angDamp: 68, mPeak: 0.55, angSoaked: 68, angSlurry: 14,
    soak: 1, hold: 1, drain: 0, dryRate: 1, erode: 1, grain: 1,
    col: ['#efd59c', '#c29c62', '#a17c4a'], gcol: ['#e3c487', '#b48f58', '#94703f'] },
  { name: 'soil', firm: 0.55, grip: 0.85, wetFirm: 0.45, wetGrip: 0.68,
    angDry: 40, angDamp: 62, mPeak: 0.5, angSoaked: 55, angSlurry: 18,
    soak: 0.7, hold: 1.8, drain: 0, dryRate: 0.55, erode: 0.75, grain: 1.05,
    col: ['#9a7150', '#76543a', '#5c412c'], gcol: ['#8c6546', '#6b4b33', '#533a27'] },
  { name: 'gravel', firm: 0.85, grip: 0.8, wetFirm: 0.85, wetGrip: 0.8,
    angDry: 39, angDamp: 40, mPeak: 0.5, angSoaked: 40, angSlurry: 35,
    soak: 3, hold: 0.5, drain: 0.045, dryRate: 3, erode: 0.12, grain: 1.35,
    col: ['#b3aea4', '#94908a', '#7d7a75'], gcol: ['#a7a298', '#8a867f', '#75716b'] },
  { name: 'clay', firm: 0.6, grip: 0.9, wetFirm: 0.35, wetGrip: 0.45,
    angDry: 44, angDamp: 77, mPeak: 0.5, angSoaked: 52, angSlurry: 30,
    soak: 0.1, hold: 1.4, drain: 0, dryRate: 0.22, erode: 0.3, grain: 1.1,
    col: ['#dc9566', '#bf7346', '#a35e38'], gcol: ['#d08a5a', '#b26a40', '#97552f'] },
];
export const GROUND_LAYER = 0.004;  // this much of a new kind landed on a cell (all at once or bit by bit) covers it
const GROUND_SEED = 7;              // the starting patches are the same every fresh fill
const rad = (d) => Math.tan(d * Math.PI / 180);
const G_TD = Float32Array.from(GROUND, (g) => rad(g.angDry));
const G_TK = Float32Array.from(GROUND, (g) => rad(g.angDamp));
const G_TS = Float32Array.from(GROUND, (g) => rad(g.angSoaked));
const G_TL = Float32Array.from(GROUND, (g) => rad(g.angSlurry));
const G_MP = Float32Array.from(GROUND, (g) => g.mPeak);
const G_IMP = Float32Array.from(GROUND, (g) => 1 / g.mPeak);
const G_IMQ = Float32Array.from(GROUND, (g) => 1 / (1 - g.mPeak));
const G_SOAK = Float32Array.from(GROUND, (g) => g.soak);
const G_HOLD = Float32Array.from(GROUND, (g) => g.hold);
const G_DRAIN = Float32Array.from(GROUND, (g) => g.drain);
const G_DRY = Float32Array.from(GROUND, (g) => g.dryRate);
const G_ERODE = Float32Array.from(GROUND, (g) => g.erode);

// resting slope (tan) of ground g at moisture m under water depth w
export function restingTanG(g, m, w) {
  let t = m < G_MP[g] ? G_TD[g] + (G_TK[g] - G_TD[g]) * m * G_IMP[g] : G_TK[g] + (G_TS[g] - G_TK[g]) * (m - G_MP[g]) * G_IMQ[g];
  if (w > 0.03) { const f = 1 - (w - 0.03) / 0.06; t = f > 0 ? G_TL[g] + (t - G_TL[g]) * f : G_TL[g]; }
  return t;
}
// Water runs at this fraction of its natural pace, so it creeps down a trench slowly enough to watch
// (Eddie found full pace too fast). Everything the water does (flow, soaking, carrying sand) is slowed alike.
export const WATER_PACE = 0.45;

// water (world units and seconds)
const W_G = 100;            // toy gravity: how hard a sloping water surface pushes
const W_LIN = 0.7;         // gentle damping, so sloshing dies away and the water can sleep
const W_FRIC = 0.012;      // bed friction: thin sheets crawl, deep trench water runs
const W_FILM = 0.0025;     // water thinner than this over an edge stays put
const W_DCAP = 0.25;       // deep pools push like water this deep (keeps the step cheap and steady)
const W_STICK = 0.01;     // surface tension: a thin sheet needs this much drop per cell to move...
const W_STICK_D = 0.02;    // ...fading away for water this deep, so trenches flow freely
const W_THIN = 5;          // extra drag on thin sheets (fading out by W_STICK_D), so trickles die away
const W_SOAK = 0.015;      // water it takes to soak dry sand fully
const W_SOAK_RATE = 0.5;   // how fast dry sand under water darkens (per second)
const W_DRY = 1e-5;
const W_ACT = 0.002;       // water moved in a block per frame below which that block is calm...
const W_CALM_U = 0.12;     // ...or when nothing in it flows faster than this (an invisible creep)
const W_WAKE = 40;         // frames a block keeps simulating after its water stops moving
const W_ERODE_CAP = 0.16;  // how much sand fast water can carry
const W_ERODE_V0 = 0.45;   // speed below which water carries nothing
const W_ERODE_MAX = 0.05;  // most sand height a cell can lose per second
// The sand is BED units deeper than the old 0.9: the sandbox floor sits at y = 0 and the wooden frame and grass are
// raised by BED (see scenery.js), so holes can go much deeper and there is far more sand to heap into tall dunes.
export const BED = 2.6;

const TAN_DRY = Math.tan(38 * Math.PI / 180);   // dry sand: the steep end of real sand (30 to 40 degrees), so heaps stand tall
const TAN_DAMP = Math.tan(68 * Math.PI / 180);  // damp sand, sandcastle walls
const TAN_SLURRY = Math.tan(14 * Math.PI / 180); // sand under standing water

export function restingTan(m, w) {
  let t;
  if (m < 0.55) t = TAN_DRY + (TAN_DAMP - TAN_DRY) * (m / 0.55);
  else t = TAN_DAMP;
  if (w > 0.03) t = TAN_SLURRY + (t - TAN_SLURRY) * Math.max(0, 1 - (w - 0.03) / 0.06);
  return t;
}

export class Sand {
  constructor(n, size) {
    this.n = n;
    this.size = size;
    this.dx = size / n;
    const N = n * n;
    this.h = new Float32Array(N);
    this.m = new Float32Array(N);
    this.w = new Float32Array(N);
    this.wd = new Float32Array(N); // water scratch (outflow scale per cell)
    this.nb = Math.ceil(n / BLOCK);
    // water flow: velocity and flux on the edge to the +x / +z neighbour, cell-centred velocity for drawing,
    // and the pinch of sand the water is carrying
    this.ux = new Float32Array(N); this.uz = new Float32Array(N);
    this.fx = new Float32Array(N); this.fz = new Float32Array(N);
    this.vx = new Float32Array(N); this.vz = new Float32Array(N);
    this.sed = new Float32Array(N);
    this.mat = new Uint8Array(N);     // kind of ground on top (index into GROUND)
    this.sedMat = new Uint8Array(N);  // kind of ground the water is carrying in sed
    this.under = new Uint8Array(N);   // kind of ground under the top layer (the same as mat: one kind all the way down)
    this.top = new Float32Array(N);   // how thick the top layer is (0 when it is one kind all the way down)
    this.fresh = new Float32Array(N); // a new kind landing bit by bit, not yet thick enough to cover the cell
    this.freshMat = new Uint8Array(N);
    this._gs = new Float64Array(GROUND.length);
    const NB = this.nb * this.nb;
    this.wake = new Uint8Array(NB);      // frames left for a block's water to keep simulating
    this.inR = new Uint8Array(NB);       // blocks simulated this frame (moving ones and their neighbours)
    this.prevR = new Uint8Array(NB);
    this.rlist = new Int32Array(NB);
    this.act = new Float32Array(NB);     // water moved in each block this frame
    this.wetBlock = new Uint8Array(NB);  // blocks holding any water
    this.blockW = new Float64Array(NB);  // water held by each block
    this.wdirty = new Uint8Array(NB);    // blocks whose water changed but not their sand (for the renderer)
    this.moistBand = new Float64Array(this.nb);
    this.maxD = 0; this.maxU = 0;
    this.pourFrame = -1e9;
    this.poured = 0; this.soaked = 0; this.dried = 0; this.lost = 0; // water bookkeeping (for tests)
    this.awake = new Uint8Array(this.nb * this.nb);   // blocks that still need settling
    this.dirty = new Uint8Array(this.nb * this.nb);   // blocks whose shape or colour changed (for the renderer)
    this.waterOn = false;
    this.waterTotal = 0;
    this.moistTotal = 0;
    this.frame = 0;
    this.sweepDir = 0;
    this.lastMoved = 0;
    this.pours = [];                       // x, z, r of water poured since the renderer last looked
    this.slides = new Float32Array(4 * 32); // x, z, dirx, dirz of sand that just slid down a steep slope
    this.slideN = 0;
  }

  idx(i, j) { return j * this.n + i; }

  // world (x,z) to continuous cell coords
  toCell(x, z) { return [(x + this.size / 2) / this.dx - 0.5, (z + this.size / 2) / this.dx - 0.5]; }
  toWorld(i, j) { return [(i + 0.5) * this.dx - this.size / 2, (j + 0.5) * this.dx - this.size / 2]; }

  inside(x, z, margin = 0) {
    const s = this.size / 2 - margin;
    return x > -s && x < s && z > -s && z < s;
  }

  // bilinear sand height at world x,z (clamped to the box)
  heightAt(x, z) { return this.sample(this.h, x, z); }
  surfaceAt(x, z) { return this.sample(this.h, x, z) + this.sample(this.w, x, z); }
  sample(arr, x, z) {
    const n = this.n;
    let [fi, fj] = this.toCell(x, z);
    fi = Math.min(n - 1.001, Math.max(0, fi));
    fj = Math.min(n - 1.001, Math.max(0, fj));
    const i = Math.floor(fi), j = Math.floor(fj);
    const a = fi - i, b = fj - j;
    const k = j * n + i;
    const i1 = Math.min(i + 1, n - 1) - i, j1 = (Math.min(j + 1, n - 1) - j) * n;
    return (arr[k] * (1 - a) + arr[k + i1] * a) * (1 - b) + (arr[k + j1] * (1 - a) + arr[k + j1 + i1] * a) * b;
  }

  // flat: a reset's fresh sand, raked nearly level (just a few soft ripples) instead of the first day's dunes
  fill(depth, seed = 1, flat = false) {
    // gentle, natural-looking surface: a few soft lumps, nothing that reads as a level
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const bumps = [];
    const nb = Math.round(9 * (this.n / 144) ** 2);
    for (let k = 0; k < nb; k++) bumps.push([rnd() * this.n, rnd() * this.n, 6 + rnd() * 16, (rnd() - 0.45) * (flat ? 0.06 : 0.22)]);
    // a few big, soft dunes and hollows away from the walls, gentle enough to stay put (well under the angle of repose)
    for (let k = 0; k < (flat ? 0 : 7); k++) {
      const big = k < 4;
      bumps.push([(0.18 + rnd() * 0.64) * this.n, (0.18 + rnd() * 0.64) * this.n, (big ? 34 : 26) + rnd() * 24, big ? 1.2 + rnd() * 1.4 : -(0.6 + rnd() * 0.8)]);
    }
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      let v = depth;
      for (const [bi, bj, r, a] of bumps) {
        const d2 = ((i - bi) ** 2 + (j - bj) ** 2) / (r * r);
        v += a * Math.exp(-d2);
      }
      const k = this.idx(i, j);
      this.h[k] = Math.max(0.05, v);
      this.m[k] = 0;
      this.w[k] = 0;
    }
    this.paintGround(!flat);
    this.sed.fill(0);
    this.resetWaterState();
    this.moistBand.fill(0); this.moistTotal = 0;
    this.awake.fill(1);
    this.dirty.fill(1);
  }

  // The starting ground: sand over most of the middle, a big soil patch, a clay hollow and a gravel pile near the
  // edges, with ragged soft borders. Always the same layout (its own seed). shape: also dig the hollow and heap the
  // pile (a fresh first-day fill); without it only the kinds of ground are laid (a flat reset, or an old save).
  paintGround(shape = false) {
    const n = this.n, mat = this.mat, h = this.h;
    mat.fill(0); this.sedMat.fill(0);
    let s = GROUND_SEED;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const hash = (i, j) => { let x = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
    // [u, v, radius] as fractions of the box, the kind, and a shape: depth of a hollow (< 0) or height of a pile (> 0)
    const patches = [[-0.3, 0.27, 0.16, 1, 0], [-0.33, -0.31, 0.07, 1, 0], [0.28, 0.24, 0.095, 3, -0.7], [0.27, -0.28, 0.085, 2, 1.1]];
    for (const [u, v, rr, g, lift] of patches) {
      const cx = (u + 0.5) * n - 0.5, cz = (v + 0.5) * n - 0.5, R = rr * n;
      const a1 = rnd() * 6.283, a2 = rnd() * 6.283, a3 = rnd() * 6.283;
      const ext = Math.ceil(R * 1.5);
      for (let j = Math.max(0, Math.floor(cz - ext)); j <= Math.min(n - 1, Math.ceil(cz + ext)); j++)
        for (let i = Math.max(0, Math.floor(cx - ext)); i <= Math.min(n - 1, Math.ceil(cx + ext)); i++) {
          const di = i - cx, dj = j - cz, th = Math.atan2(dj, di), d0 = Math.sqrt(di * di + dj * dj);
          const edge = R * (1 + 0.16 * Math.sin(3 * th + a1) + 0.09 * Math.sin(5 * th + a2) + 0.05 * Math.sin(9 * th + a3));
          const k = j * n + i;
          if (d0 / edge < 1 + (hash(i, j) - 0.5) * 0.18) mat[k] = g;
          if (shape && lift) {
            const d = d0 / R;
            if (lift < 0) { if (d < 1) { const t = 1 - d * d; h[k] = Math.max(0.05, h[k] + lift * t * t); } }
            else h[k] += lift * Math.exp(-d * d * 7);
          }
        }
    }
    this.under.set(mat); this.top.fill(0); this.fresh.fill(0);
    this.dirty.fill(1);
  }

  // the kind of ground at world (x, z): the nearest cell's (sand outside the box)
  materialAt(x, z) {
    const k = this.cellAt(x, z);
    return k < 0 ? 0 : this.mat[k];
  }

  // how the ground feels to a wheel or track at (x, z), already adjusted for wetness: { firm, grip } 0..1.
  // Wet clay goes soft and slippery, wet soil muddy, wet sand a little firmer; gravel stays the same.
  // Pass out to fill an object of your own instead of a new one.
  groundFeel(x, z, out = {}) {
    const k = this.cellAt(x, z);
    const G = GROUND[k < 0 ? 0 : this.mat[k]];
    let wet = k < 0 ? 0 : this.m[k];
    if (k >= 0 && this.w[k] > 0.02) wet = 1;
    const t = wet <= 0.3 ? 0 : wet >= 0.8 ? 1 : (wet - 0.3) / 0.5;
    out.firm = G.firm + (G.wetFirm - G.firm) * t;
    out.grip = G.grip + (G.wetGrip - G.grip) * t;
    return out;
  }

  // the nearest cell to world (x, z), or -1 outside the box
  cellAt(x, z) {
    if (!this.inside(x, z)) return -1;
    const n = this.n;
    const fi = (x + this.size / 2) / this.dx - 0.5, fj = (z + this.size / 2) / this.dx - 0.5;
    const i = Math.min(n - 1, Math.max(0, Math.round(fi))), j = Math.min(n - 1, Math.max(0, Math.round(fj)));
    return j * n + i;
  }

  // a deposit of thickness a of ground g lands on cell k (the height is already added by the caller).
  // The same kind as the top makes the top layer thicker; a new kind piles up in fresh until GROUND_LAYER of it has
  // landed (one big dump or many thin pours alike), then it is the top and the old top lies under it.
  cover(k, g, a) {
    const mat = this.mat;
    if (mat[k] === g) {
      if (this.under[k] !== g) this.top[k] += a;
      this.fresh[k] = 0;
      return;
    }
    let t = a;
    if (this.freshMat[k] === g) t += this.fresh[k];
    if (t < GROUND_LAYER) { this.fresh[k] = t; this.freshMat[k] = g; return; }
    // the old top goes under; a paper-thin old top is lost into the new layer and the deeper kind stays under
    if (mat[k] === this.under[k] || this.top[k] >= GROUND_LAYER) this.under[k] = mat[k];
    mat[k] = g;
    this.top[k] = this.under[k] === g ? 0 : t;
    this.fresh[k] = 0;
  }
  // t of the cell's height was taken off the top (the height is already lowered by the caller): the fresh dusting
  // goes first, then the top layer, and a top dug right through shows the kind under it
  lose(k, t) {
    const f = this.fresh[k];
    if (f > 0) { if (f >= t) { this.fresh[k] = f - t; return; } this.fresh[k] = 0; t -= f; }
    const u = this.under[k];
    if (this.mat[k] === u) return;
    const r = this.top[k] - t;
    if (r > 0) this.top[k] = r; else { this.mat[k] = u; this.top[k] = 0; }
  }
  // what a bite of t off the top of cell k is made of, added into gs (by kind)
  biteKinds(k, t, gs) {
    const f = this.fresh[k];
    if (f > 0) { const a = f < t ? f : t; gs[this.freshMat[k]] += a; t -= a; }
    if (t <= 0) return;
    const g = this.mat[k], u = this.under[k];
    if (g === u) { gs[g] += t; return; }
    const a = this.top[k] < t ? this.top[k] : t;
    gs[g] += a; gs[u] += t - a;
  }
  // Quick build (build.js): cell k becomes ground g, topT thick, over kind u (u === g: one kind all the way down)
  setGround(k, g, u = g, topT = 0) {
    this.mat[k] = g; this.under[k] = u; this.top[k] = u === g ? 0 : Math.max(GROUND_LAYER, topT); this.fresh[k] = 0;
  }
  // Quick build: set the water at cell k to v (kept in the water bookkeeping; call wakeCells over the cells after)
  setWaterCell(k, v) {
    const n = this.n, B = BLOCK, b = (((k / n) | 0) / B | 0) * this.nb + ((k % n) / B | 0);
    const d = v - this.w[k];
    if (d === 0) return;
    this.w[k] = v;
    this.blockW[b] += d;
    this.waterTotal += d;
    if (d > 0) { this.poured += d; this.wetBlock[b] = 1; } else this.dried -= d;
    this.wake[b] = W_WAKE; this.wdirty[b] = 1;
    this.waterOn = true; this.pourFrame = this.frame;
  }

  wakeCells(i0, j0, i1, j1) {
    const B = BLOCK, nb = this.nb;
    const bi0 = Math.max(0, Math.floor(i0 / B) - 1), bj0 = Math.max(0, Math.floor(j0 / B) - 1);
    const bi1 = Math.min(nb - 1, Math.floor(i1 / B) + 1), bj1 = Math.min(nb - 1, Math.floor(j1 / B) + 1);
    for (let bj = bj0; bj <= bj1; bj++) for (let bi = bi0; bi <= bi1; bi++) {
      const b = bj * nb + bi;
      this.awake[b] = 1;
      this.dirty[b] = 1;
      // moved sand can let standing water flow again
      if (this.wetBlock[b]) { this.wake[b] = W_WAKE; this.waterOn = true; }
    }
  }

  markDirtyCells(i0, j0, i1, j1) {
    const B = BLOCK, nb = this.nb;
    for (let bj = Math.max(0, Math.floor(j0 / B)); bj <= Math.min(nb - 1, Math.floor(j1 / B)); bj++)
      for (let bi = Math.max(0, Math.floor(i0 / B)); bi <= Math.min(nb - 1, Math.floor(i1 / B)); bi++)
        this.dirty[bj * nb + bi] = 1;
  }

  // ---------- edits (all conserve sand) ----------

  // Remove sand above a cutting height inside a disc. Returns the volume taken
  // (in cell-height units: sum of height removed), never more than maxVol.
  cutBelow(x, z, r, cutY, maxVol, outMoist) {
    if (maxVol <= 0) return 0;
    const n = this.n;
    const [ci, cj] = this.toCell(x, z);
    const rc = r / this.dx;
    const i0 = Math.max(0, Math.floor(ci - rc)), i1 = Math.min(n - 1, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(n - 1, Math.ceil(cj + rc));
    let want = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i - ci, j - cj) / rc;
      if (d > 1) continue;
      const c = cutY + (1 - Math.cos(Math.min(1, d) * Math.PI / 2)) * r * 0.5; // rounded bucket edge
      const k = j * n + i;
      if (this.h[k] > c) want += this.h[k] - Math.max(0, c);
    }
    if (want <= 0) { if (outMoist) outMoist.mat = this.materialAt(x, z); return 0; }
    const f = Math.min(1, maxVol / want);
    let got = 0, mo = 0;
    const gs = this._gs;
    gs.fill(0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i - ci, j - cj) / rc;
      if (d > 1) continue;
      const c = cutY + (1 - Math.cos(Math.min(1, d) * Math.PI / 2)) * r * 0.5;
      const k = j * n + i;
      if (this.h[k] > c) {
        const take = (this.h[k] - Math.max(0, c)) * f;
        this.h[k] -= take;
        got += take;
        mo += take * this.m[k];
        // what the bite takes: the top layer first, then what lies under it
        this.biteKinds(k, take, gs);
        this.lose(k, take);
      }
    }
    if (outMoist) {
      outMoist.v = got > 0 ? mo / got : 0;
      // the kind of ground most of the bite was (ties go to the lower index)
      let best = 0;
      for (let q = 1; q < gs.length; q++) if (gs[q] > gs[best]) best = q;
      outMoist.mat = best;
    }
    this.wakeCells(i0, j0, i1, j1);
    return got;
  }

  // Add a soft mound of the given volume (cell-height units). mat (optional): the kind of ground it is made of;
  // it covers the cells where it lands (see cover). Without it the mound is more of the ground it lands on.
  addMound(x, z, r, vol, moist = 0, mat = -1) {
    if (vol <= 0) return;
    const n = this.n;
    const g = mat >= 0 && mat < GROUND.length ? mat | 0 : -1;
    const [ci, cj] = this.toCell(x, z);
    const rc = Math.max(1.5, r / this.dx);
    const i0 = Math.max(0, Math.floor(ci - rc)), i1 = Math.min(n - 1, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(n - 1, Math.ceil(cj + rc));
    let wsum = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i - ci, j - cj) / rc;
      if (d < 1) wsum += (1 - d * d);
    }
    if (wsum <= 0) { // fall back to the nearest cell
      const k = this.idx(Math.round(Math.min(n - 1, Math.max(0, ci))), Math.round(Math.min(n - 1, Math.max(0, cj))));
      this.h[k] += vol;
      this.cover(k, g >= 0 ? g : this.mat[k], vol);
    } else {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i - ci, j - cj) / rc;
        if (d >= 1) continue;
        const k = j * n + i;
        const a = vol * (1 - d * d) / wsum;
        const h0 = this.h[k];
        this.m[k] = (this.m[k] * h0 + moist * a) / Math.max(1e-6, h0 + a);
        this.h[k] = h0 + a;
        this.cover(k, g >= 0 ? g : this.mat[k], a);
      }
    }
    this.wakeCells(i0, j0, i1, j1);
  }

  // A finger dragged through the sand: a shallow furrow, sand pushed up on both sides.
  plow(x0, z0, x1, z1, r, depth) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(len / (this.dx * 0.6)));
    const dirx = len > 1e-6 ? (x1 - x0) / len : 1, dirz = len > 1e-6 ? (z1 - z0) / len : 0;
    let moved = 0;
    const mo = { v: 0 };
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      if (!this.inside(x, z)) continue;
      // cut to a little below the local surface, capped per step so a stroke stays a gentle furrow
      const ground = this.heightAt(x, z);
      const cut = Math.max(0, ground - depth);
      const got = this.cutBelow(x, z, r, cut, 0.06 * (r / this.dx) ** 2, mo);
      if (got <= 0) continue;
      moved += got;
      // push to both sides of the stroke
      const px = -dirz, pz = dirx;
      const off = r * 1.25;
      this.addMound(x + px * off, z + pz * off, r * 0.8, got * 0.5, mo.v, mo.mat);
      this.addMound(x - px * off, z - pz * off, r * 0.8, got * 0.5, mo.v, mo.mat);
    }
    return moved;
  }

  // A fingertip poke: a little dimple with a rim.
  poke(x, z, r) {
    const mo = { v: 0 };
    const ground = this.heightAt(x, z);
    const got = this.cutBelow(x, z, r, Math.max(0, ground - r * 0.5), 1e9, mo);
    if (got <= 0) return;
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2;
      this.addMound(x + Math.cos(a) * r * 1.3, z + Math.sin(a) * r * 1.3, r * 0.7, got / 6, mo.v, mo.mat);
    }
  }

  // Flatten the footprint of a track (keeps the volume, evens the height): track pads pressing the sand.
  flattenRect(cx, cz, ax, az, halfL, halfW, strength) {
    const n = this.n;
    const [ci, cj] = this.toCell(cx, cz);
    const ext = Math.hypot(halfL, halfW) / this.dx + 1;
    const i0 = Math.max(0, Math.floor(ci - ext)), i1 = Math.min(n - 1, Math.ceil(ci + ext));
    const j0 = Math.max(0, Math.floor(cj - ext)), j1 = Math.min(n - 1, Math.ceil(cj + ext));
    let sum = 0, cnt = 0;
    const cells = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const [x, z] = this.toWorld(i, j);
      const dxw = x - cx, dzw = z - cz;
      const l = dxw * ax + dzw * az, w = -dxw * az + dzw * ax;
      if (Math.abs(l) > halfL || Math.abs(w) > halfW) continue;
      const k = j * n + i;
      cells.push(k);
      sum += this.h[k];
      cnt++;
    }
    if (!cnt) return;
    const mean = sum / cnt;
    for (const k of cells) {
      const d = (mean - this.h[k]) * strength;
      this.h[k] += d;
      if (d > 0) this.cover(k, this.mat[k], d); else if (d < 0) this.lose(k, -d);
    }
    this.wakeCells(i0, j0, i1, j1);
  }

  addWater(x, z, r, vol) {
    const n = this.n, nb = this.nb, B = BLOCK;
    const [ci, cj] = this.toCell(x, z);
    const rc = Math.max(1, r / this.dx);
    const i0 = Math.max(0, Math.floor(ci - rc)), i1 = Math.min(n - 1, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(n - 1, Math.ceil(cj + rc));
    let cnt = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(i - ci, j - cj) <= rc) cnt++;
    if (!cnt || !(vol > 0)) return;
    const a = vol / cnt;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot(i - ci, j - cj) > rc) continue;
      this.w[j * n + i] += a;
      const b = ((j / B) | 0) * nb + ((i / B) | 0);
      this.blockW[b] += a;
      this.wetBlock[b] = 1;
    }
    this.waterTotal += vol;
    this.poured += vol;
    this.waterOn = true;
    this.pourFrame = this.frame;
    if (this.pours.length < 24) this.pours.push(x, z, r);   // for the ripple rings (read and cleared by the renderer)
    // wake the water here; the sand under it is woken by the water step every few frames
    for (let bj = Math.floor(j0 / B); bj <= Math.floor(j1 / B); bj++)
      for (let bi = Math.floor(i0 / B); bi <= Math.floor(i1 / B); bi++) { this.wake[bj * nb + bi] = W_WAKE; this.wdirty[bj * nb + bi] = 1; }
  }

  // a wheel or track wading through water shoves some of it aside (volume kept): frac of the water within r of (x, z)
  // goes to within r of (tx, tz). Returns how much moved.
  moveWater(x, z, r, tx, tz, frac) {
    const n = this.n, nb = this.nb, B = BLOCK, w = this.w;
    const [ci, cj] = this.toCell(x, z);
    const rc = Math.max(1, r / this.dx);
    const i0 = Math.max(0, Math.floor(ci - rc)), i1 = Math.min(n - 1, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(n - 1, Math.ceil(cj + rc));
    let vol = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot(i - ci, j - cj) > rc) continue;
      const k = j * n + i, t = w[k] * frac;
      if (t <= 1e-6) continue;
      w[k] -= t; vol += t;
      this.blockW[((j / B) | 0) * nb + ((i / B) | 0)] -= t;
    }
    if (vol <= 0) return 0;
    if (!this.inside(tx, tz, 0.1)) { tx = Math.max(-this.size / 2 + 0.2, Math.min(this.size / 2 - 0.2, tx)); tz = Math.max(-this.size / 2 + 0.2, Math.min(this.size / 2 - 0.2, tz)); }
    const keep = [this.poured, this.waterTotal, this.pours.length];
    this.addWater(tx, tz, r, vol);
    this.poured = keep[0]; this.waterTotal = keep[1]; this.pours.length = keep[2];   // moved, not new
    for (let bj = Math.floor(j0 / B); bj <= Math.floor(j1 / B); bj++)
      for (let bi = Math.floor(i0 / B); bi <= Math.floor(i1 / B); bi++) { this.wake[bj * nb + bi] = W_WAKE; this.wdirty[bj * nb + bi] = 1; }
    return vol;
  }

  // wheels and tracks in water stir sand up off the bed; the water carries it off and drops it where it slows
  churn(x, z, r, amt) {
    const n = this.n, nb = this.nb, B = BLOCK, h = this.h, w = this.w, sed = this.sed;
    const [ci, cj] = this.toCell(x, z);
    const rc = Math.max(1, r / this.dx);
    const i0 = Math.max(0, Math.floor(ci - rc)), i1 = Math.min(n - 1, Math.ceil(ci + rc));
    const j0 = Math.max(0, Math.floor(cj - rc)), j1 = Math.min(n - 1, Math.ceil(cj + rc));
    let got = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot(i - ci, j - cj) > rc) continue;
      const k = j * n + i;
      if (w[k] < 0.02 || h[k] <= 0.1) continue;
      const t = Math.min(amt, h[k] - 0.1, w[k] * 0.5);
      if (t <= 0) continue;
      if (t > sed[k]) this.sedMat[k] = this.mat[k];
      h[k] -= t; sed[k] += t; got += t;
      this.lose(k, t);
    }
    if (got > 0) this.wakeCells(i0, j0, i1, j1);
    return got;
  }

  // ---------- simulation ----------

  step(dt) {
    this.frame++;
    if (this.waterOn) this.stepWater(dt * WATER_PACE);
    this.stepMoisture(dt);
    this.lastMoved = this.settle();
  }

  settle() {
    const n = this.n, B = BLOCK, nb = this.nb, h = this.h, m = this.m, w = this.w, dx = this.dx, mat = this.mat;
    const under = this.under, fresh = this.fresh, top = this.top;
    const diag = dx * Math.SQRT2;
    const NI = [1, -1, 0, 0, 1, -1, 1, -1];
    const NJ = [0, 0, 1, -1, 1, 1, -1, -1];
    const ND = [dx, dx, dx, dx, diag, diag, diag, diag];
    const ex = new Float32Array(8);
    const slack = dx * 0.025;
    let total = 0;
    const flip = (this.sweepDir ^= 1);
    const wakeNext = [];
    for (let bj0 = 0; bj0 < nb; bj0++) for (let bi0 = 0; bi0 < nb; bi0++) {
      const bj = flip ? nb - 1 - bj0 : bj0, bi = flip ? nb - 1 - bi0 : bi0;
      const b = bj * nb + bi;
      if (!this.awake[b]) continue;
      let moved = 0;
      const jStart = bj * B, jEnd = Math.min(n, jStart + B);
      const iStart = bi * B, iEnd = Math.min(n, iStart + B);
      for (let jj = jStart; jj < jEnd; jj++) {
        const j = flip ? jEnd - 1 - (jj - jStart) : jj;
        for (let ii = iStart; ii < iEnd; ii++) {
          const i = flip ? iEnd - 1 - (ii - iStart) : ii;
          const k = j * n + i;
          const hk = h[k];
          if (hk <= 0) continue;
          // quick test before the full one: most cells are nowhere near their resting slope. Even the loosest sand
          // (under water) holds TAN_SLURRY, and dry sand TAN_DRY, so a cell whose drop to its lowest neighbour is
          // under that can't slide. Skips the per-neighbour resting angle for nearly every cell.
          // (Sand is the loosest kind of ground both dry and under water, so these bounds hold for every kind.)
          let lo = hk;
          if (i > 0 && i < n - 1 && j > 0 && j < n - 1) {
            const kn = k - n, ks = k + n;
            lo = Math.min(h[k - 1], h[k + 1], h[kn], h[ks], h[kn - 1], h[kn + 1], h[ks - 1], h[ks + 1]);
            const drop = hk - lo - slack;
            if (drop < TAN_SLURRY * dx) continue;
            if (drop < TAN_DRY * dx && w[k] < 0.03 && w[k - 1] < 0.03 && w[k + 1] < 0.03 && w[kn] < 0.03 && w[ks] < 0.03 &&
              w[kn - 1] < 0.03 && w[kn + 1] < 0.03 && w[ks - 1] < 0.03 && w[ks + 1] < 0.03) continue;
          }
          let maxEx = 0, sumEx = 0, qMax = 0;
          // the sliding cell's kind of ground sets the resting angle (the same curve as restingTanG, inlined)
          const g = mat[k], tD = G_TD[g], tK = G_TK[g], tS = G_TS[g], tL = G_TL[g], mP = G_MP[g], iP = G_IMP[g], iQ = G_IMQ[g];
          for (let q = 0; q < 8; q++) {
            const i2 = i + NI[q], j2 = j + NJ[q];
            ex[q] = 0;
            if (i2 < 0 || j2 < 0 || i2 >= n || j2 >= n) continue;
            const k2 = j2 * n + i2;
            const mm = (m[k] + m[k2]) * 0.5, ww = w[k] > w[k2] ? w[k] : w[k2];
            let tanA = mm < mP ? tD + (tK - tD) * mm * iP : tK + (tS - tK) * (mm - mP) * iQ;
            if (ww > 0.03) { const f = 1 - (ww - 0.03) / 0.06; tanA = f > 0 ? tL + (tanA - tL) * f : tL; }
            const e = hk - h[k2] - tanA * ND[q];
            if (e > 0) { ex[q] = e; sumEx += e; if (e > maxEx) { maxEx = e; qMax = q; } }
          }
          // a small dead band (static friction): a slope a hair steeper than its resting angle stays put.
          // Without it, piles creep forever as damp sand slowly dries, and the game never rests.
          if (maxEx < slack) continue;
          const amount = Math.min(hk, maxEx * 0.42);
          // what slides is the top layer, or mostly what lies under it when the slide cuts deeper than the top
          const gd = under[k] !== g && top[k] < amount * 0.5 ? under[k] : g;
          for (let q = 0; q < 8; q++) {
            if (ex[q] <= 0) continue;
            const k2 = (j + NJ[q]) * n + (i + NI[q]);
            const a = amount * ex[q] / sumEx;
            const h2 = h[k2];
            m[k2] = (m[k2] * h2 + m[k] * a) / Math.max(1e-6, h2 + a);
            h[k2] = h2 + a;
            // what slides down covers what it lands on (see cover; a plain one-kind cell of the same kind needs nothing)
            if (mat[k2] !== gd) this.cover(k2, gd, a); else if (under[k2] !== gd) top[k2] += a;
          }
          h[k] = hk - amount;
          if (fresh[k] > 0) this.lose(k, amount);
          else if (g !== under[k]) { const r = top[k] - amount; if (r > 0) top[k] = r; else { mat[k] = under[k]; top[k] = 0; } }
          moved += amount;
          // a real slide (not a creep): remember a few, so loose grains can be seen tumbling down it
          if (amount > dx * 0.12 && this.slideN < 32 && Math.random() < 0.06) {
            const o = this.slideN++ * 4, L = ND[qMax];
            this.slides[o] = (i + 0.5) * dx - this.size / 2; this.slides[o + 1] = (j + 0.5) * dx - this.size / 2;
            this.slides[o + 2] = NI[qMax] * dx / L; this.slides[o + 3] = NJ[qMax] * dx / L;
          }
        }
      }
      total += moved;
      if (moved > 2e-4) {
        this.dirty[b] = 1;
        wakeNext.push(bi, bj);
      } else {
        if (moved > 0) this.dirty[b] = 1;
        this.awake[b] = 0;
      }
    }
    for (let q = 0; q < wakeNext.length; q += 2) {
      const bi = wakeNext[q], bj = wakeNext[q + 1];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = bi + di, y = bj + dj;
        if (x >= 0 && y >= 0 && x < nb && y < nb) this.awake[y * nb + x] = 1;
      }
    }
    return total;
  }

  // Shallow water as "virtual pipes": every cell edge carries a flow velocity that gravity
  // speeds up along the slope of the water surface and friction slows down. The water that
  // crosses an edge is that velocity times the depth on the upstream side, scaled down so a cell
  // never gives away more than it holds. So water runs down trenches, races round corners, fills
  // holes and levels out, and the total is kept exactly apart from soaking and thin-film drying.
  //
  // Only 16x16 blocks where water is moving (plus a ring of neighbours) are simulated. A block
  // goes quiet when its water stops moving; when no block is moving the water sleeps
  // (waterOn = false) and stays exactly where it is until poured on or the sand under it changes.
  stepWater(dt) {
    const n = this.n, nb = this.nb, B = BLOCK, NB = nb * nb, dx = this.dx;
    const h = this.h, w = this.w, m = this.m, ux = this.ux, uz = this.uz, fx = this.fx, fz = this.fz;
    const sc = this.wd, sed = this.sed, vx = this.vx, vz = this.vz, mat = this.mat, sedMat = this.sedMat;
    const inR = this.inR, prevR = this.prevR, wake = this.wake, list = this.rlist, act = this.act;

    // 1. the region: moving blocks and their neighbours
    inR.fill(0);
    for (let b = 0; b < NB; b++) {
      if (!wake[b]) continue;
      const bi = b % nb, bj = (b / nb) | 0;
      for (let y = Math.max(0, bj - 1); y <= Math.min(nb - 1, bj + 1); y++)
        for (let x = Math.max(0, bi - 1); x <= Math.min(nb - 1, bi + 1); x++) inR[y * nb + x] = 1;
    }
    // blocks that are dry with dry neighbours have nothing to do this frame
    const wetB = this.wetBlock;
    let L = 0, any = false;
    let maxD = this.maxD;
    for (let b = 0; b < NB; b++) {
      if (inR[b]) {
        any = true;
        if (!prevR[b]) maxD = Math.max(maxD, this.blockMaxDepth(b));
        const bi = b % nb;
        if (wetB[b] || (bi > 0 && wetB[b - 1]) || (bi < nb - 1 && wetB[b + 1]) || (b >= nb && wetB[b - nb]) || (b + nb < NB && wetB[b + nb])) list[L++] = b;
      } else if (prevR[b]) this.releaseBlock(b);
    }
    prevR.set(inR);
    if (!any) { this.sleepWater(); return; }

    // 2. substeps: enough that waves and flow cross under half a cell per substep
    const speed = Math.sqrt(W_G * Math.min(maxD, W_DCAP)) + this.maxU;
    const nsub = Math.max(1, Math.min(4, Math.ceil(speed * dt / (dx * 0.6))));
    const dts = dt / nsub;
    const gdt = W_G * dts / dx, cf = dts / dx, umax = 0.5 * dx / dts;
    const lin = W_LIN * dts, fric = W_FRIC * dts, thin = W_THIN * dts / W_STICK_D;
    for (let s = 0; s < nsub; s++) {
      // 2a. accelerate each edge by the surface slope, damp it, and find the water it wants to carry.
      // Blocks run in ascending order, so when a cell is reached its left and lower edges are already
      // done and the share of its water it may give away can be worked out at once.
      for (let q = 0; q < L; q++) {
        const b = list[q], bi = b % nb, bj = (b / nb) | 0;
        const iS = bi * B, iE = Math.min(n, iS + B), jS = bj * B, jE = Math.min(n, jS + B);
        // an edge is simulated only when both its cells are in the region
        const iLast = bi < nb - 1 && inR[b + 1] ? iE : iE - 1;
        const jLast = bj < nb - 1 && inR[b + nb] ? jE : jE - 1;
        for (let j = jS; j < jE; j++) {
          for (let i = iS, k = j * n + iS; i < iE; i++, k++) {
            const wk = w[k], hk = h[k], sk = hk + wk;
            if (i < iLast) {
              const k2 = k + 1, w2 = w[k2];
              if (wk < W_DRY && w2 < W_DRY) { ux[k] = 0; fx[k] = 0; }
              else {
                const h2 = h[k2], s2 = h2 + w2, bed = hk > h2 ? hk : h2;
                let ds = sk - s2, u = ux[k];
                const dg = (ds > 0 ? sk : s2) - bed;
                if (dg < W_STICK_D) {
                  const thr = W_STICK * (1 - dg / W_STICK_D);
                  if (ds > thr) ds -= thr; else if (ds < -thr) ds += thr; else { ds = 0; u *= 0.5; }
                }
                u += gdt * ds;
                const d = (u > 0 ? sk : s2) - bed;
                if (d <= W_FILM) { u = 0; fx[k] = 0; }
                else {
                  u /= 1 + lin + fric * (u < 0 ? -u : u) / (d + 0.004) + (d < W_STICK_D ? thin * (W_STICK_D - d) : 0);
                  if (u > umax) u = umax; else if (u < -umax) u = -umax;
                  fx[k] = u * (d < W_DCAP ? d : W_DCAP) * cf;
                }
                ux[k] = u;
              }
            } else { ux[k] = 0; fx[k] = 0; }
            if (j < jLast) {
              const k2 = k + n, w2 = w[k2];
              if (wk < W_DRY && w2 < W_DRY) { uz[k] = 0; fz[k] = 0; }
              else {
                const h2 = h[k2], s2 = h2 + w2, bed = hk > h2 ? hk : h2;
                let ds = sk - s2, u = uz[k];
                const dg = (ds > 0 ? sk : s2) - bed;
                if (dg < W_STICK_D) {
                  const thr = W_STICK * (1 - dg / W_STICK_D);
                  if (ds > thr) ds -= thr; else if (ds < -thr) ds += thr; else { ds = 0; u *= 0.5; }
                }
                u += gdt * ds;
                const d = (u > 0 ? sk : s2) - bed;
                if (d <= W_FILM) { u = 0; fz[k] = 0; }
                else {
                  u /= 1 + lin + fric * (u < 0 ? -u : u) / (d + 0.004) + (d < W_STICK_D ? thin * (W_STICK_D - d) : 0);
                  if (u > umax) u = umax; else if (u < -umax) u = -umax;
                  fz[k] = u * (d < W_DCAP ? d : W_DCAP) * cf;
                }
                uz[k] = u;
              }
            } else { uz[k] = 0; fz[k] = 0; }
            // 2b. no cell may give away more water than it holds
            let o = 0, f = fx[k];
            if (f > 0) o += f;
            f = fz[k]; if (f > 0) o += f;
            if (i > 0) { f = fx[k - 1]; if (f < 0) o -= f; }
            if (j > 0) { f = fz[k - n]; if (f < 0) o -= f; }
            sc[k] = o > wk ? wk / o : 1;
          }
        }
      }
      // 2c. move the water (and any sand it carries) across the edges
      for (let q = 0; q < L; q++) {
        const b = list[q], bi = b % nb, bj = (b / nb) | 0;
        const iS = bi * B, iE = Math.min(n, iS + B), jS = bj * B, jE = Math.min(n, jS + B);
        let moved = 0;
        for (let j = jS; j < jE; j++) {
          for (let i = iS, k = j * n + iS; i < iE; i++, k++) {
            let f = fx[k];
            if (f !== 0) {
              const src = f > 0 ? k : k + 1, dst = f > 0 ? k + 1 : k;
              const sf = sc[src];
              if (sf < 1) { f *= sf; fx[k] = f; ux[k] *= sf; }
              const a = f > 0 ? f : -f;
              if (a > 0) {
                const ws = w[src], ss = sed[src];
                if (ss > 0) { const c = Math.min(ss, a * ss / ws); sed[src] = ss - c; if (c > sed[dst]) sedMat[dst] = sedMat[src]; sed[dst] += c; }
                w[src] = ws - a; w[dst] += a;
                moved += a;
              }
            }
            f = fz[k];
            if (f !== 0) {
              const src = f > 0 ? k : k + n, dst = f > 0 ? k + n : k;
              const sf = sc[src];
              if (sf < 1) { f *= sf; fz[k] = f; uz[k] *= sf; }
              const a = f > 0 ? f : -f;
              if (a > 0) {
                const ws = w[src], ss = sed[src];
                if (ss > 0) { const c = Math.min(ss, a * ss / ws); sed[src] = ss - c; if (c > sed[dst]) sedMat[dst] = sedMat[src]; sed[dst] += c; }
                w[src] = ws - a; w[dst] += a;
                moved += a;
              }
            }
          }
        }
        act[b] += moved;
      }
    }

    // 3. once a frame: soak into dry sand, dry thin films, flow velocity for the renderer, a little erosion
    const soakRate = W_SOAK_RATE * dt, film = 0.0004 * dt;
    const smooth = 1 - Math.exp(-dt * 8); // the drawn flow eases, so nothing flickers
    const eroMax = W_ERODE_MAX * dt;
    let newMaxD = 0, newMaxU = 0;
    for (let q = 0; q < L; q++) {
      const b = list[q], bi = b % nb, bj = (b / nb) | 0;
      const iS = bi * B, iE = Math.min(n, iS + B), jS = bj * B, jE = Math.min(n, jS + B);
      let bw = 0, wet = 0, moving = 0, soaked = false, eroded = 0, bu = 0, drained = 0;
      for (let j = jS; j < jE; j++) {
        for (let i = iS, k = j * n + iS; i < iE; i++, k++) {
          let wk = w[k];
          if (wk <= 0) {
            if (wk < 0) { this.lost -= wk; w[k] = 0; }
            if (sed[k] > 0) { h[k] += sed[k]; this.cover(k, sedMat[k], sed[k]); sed[k] = 0; eroded = 1; }
            if (vx[k] !== 0 || vz[k] !== 0) { vx[k] = 0; vz[k] = 0; moving = 1; }
            continue;
          }
          // soak: dry ground drinks a little and darkens (gravel fast, clay very slowly, so water pools on clay),
          // and wet gravel lets puddles seep straight through
          const mk = m[k], gk = mat[k];
          if (h[k] > 0.01) {
            if (mk < 1) {
              const hold = W_SOAK * G_HOLD[gk];
              const soak = Math.min(wk, soakRate * G_SOAK[gk] * (1 - mk) * hold);
              wk -= soak;
              this.soaked += soak;
              m[k] = Math.min(1, mk + soak / hold);
              soaked = true;
            }
            const dr = G_DRAIN[gk];
            if (dr > 0 && wk > 0) { const s2 = Math.min(wk, dr * dt); wk -= s2; this.soaked += s2; drained = 1; }
          }
          // puddles stay; only a paper-thin film dries up, so slopes don't glisten forever
          if (wk < 0.0025) { const f = Math.min(wk, film); wk -= f; this.dried += f; }
          if (wk < 1e-4) { this.dried += wk; wk = 0; }
          w[k] = wk;
          if (wk === 0) {
            if (sed[k] > 0) { h[k] += sed[k]; this.cover(k, sedMat[k], sed[k]); sed[k] = 0; eroded = 1; }
            if (vx[k] !== 0 || vz[k] !== 0) { vx[k] = 0; vz[k] = 0; moving = 1; }
            continue;
          }
          // flow at the cell centre, eased over a few frames
          const cu = 0.5 * (ux[k] + (i > 0 ? ux[k - 1] : 0));
          const cv = 0.5 * (uz[k] + (j > 0 ? uz[k - n] : 0));
          let a = vx[k] + (cu - vx[k]) * smooth, c = vz[k] + (cv - vz[k]) * smooth;
          if (a < 1e-3 && a > -1e-3 && c < 1e-3 && c > -1e-3) { a = 0; c = 0; }
          vx[k] = a; vz[k] = c;
          const sp = Math.sqrt(a * a + c * c);
          if (sp > 0) moving = 1;
          // erosion: fast water lifts a pinch of sand and drops it again where it slows
          const cap = W_ERODE_CAP * Math.max(0, sp - W_ERODE_V0) * Math.min(wk, 0.08);
          const sk = sed[k];
          if (sk < cap) {
            const hk = h[k];
            if (hk > 0.1) {
              // steep beds (trench walls) give up sand more easily
              const g = Math.max(
                Math.abs(hk - h[i > 0 ? k - 1 : k]), Math.abs(hk - h[i < n - 1 ? k + 1 : k]),
                Math.abs(hk - h[j > 0 ? k - n : k]), Math.abs(hk - h[j < n - 1 ? k + n : k])) / dx;
              // gravel barely budges, clay and soil hold together better than sand
              const ge = G_ERODE[gk];
              const take = Math.min((cap - sk) * dt * 3 * (0.4 + Math.min(1.5, g)) * ge, eroMax * ge, hk - 0.1);
              if (take > 0) {
                if (take > sk) sedMat[k] = gk;
                h[k] = hk - take; sed[k] = sk + take; eroded += take;
                if (gk !== this.under[k] || this.fresh[k] > 0) this.lose(k, take);
              }
            }
          } else if (sk > 0) {
            const drop = Math.min(sk, (sk - cap) * dt * 2 + (wk < 0.01 ? sk * dt * 4 : 0));
            h[k] += drop; sed[k] = sk - drop; eroded += drop;
            if (sedMat[k] !== gk) this.cover(k, sedMat[k], drop); else if (this.under[k] !== gk) this.top[k] += drop;
          }
          bw += wk; wet++;
          if (wk > newMaxD) newMaxD = wk;
          const um = Math.max(ux[k] < 0 ? -ux[k] : ux[k], uz[k] < 0 ? -uz[k] : uz[k]);
          if (um > bu) bu = um;
        }
      }
      if (bu > newMaxU) newMaxU = bu;
      if (bu < W_CALM_U) act[b] = 0; // creeping too slowly to see: let the block rest
      if (drained) act[b] += W_ACT * 2; // water still seeping through gravel: keep the block going until it has gone
      this.blockW[b] = bw;
      if (!wet && wetB[b]) this.clearEdges(b); // just ran dry: no stale flow left on its edges
      wetB[b] = wet > 0 ? 1 : 0;
      const busy = act[b] > W_ACT;
      if (wet || moving) this.wdirty[b] = 1;
      if ((soaked && (this.frame & 7) === 0) || eroded > 1e-4) this.dirty[b] = 1;
      // water changes how steep the sand may stand, so let moving wet blocks settle
      if ((busy && (this.frame & 3) === 0) || eroded > 1e-4) this.awake[b] = 1;
    }
    this.maxD = newMaxD;
    this.maxU = newMaxU;

    let total = 0, anyWake = false;
    for (let b = 0; b < NB; b++) {
      total += this.blockW[b];
      if (inR[b]) { if (act[b] > W_ACT) wake[b] = W_WAKE; else if (wake[b]) wake[b]--; act[b] = 0; }
      if (wake[b]) anyWake = true;
    }
    this.waterTotal = total;
    if (!anyWake && this.frame - this.pourFrame > 30) this.sleepWater();
  }

  // the deepest water in a block (for choosing how many substeps to take)
  blockMaxDepth(b) {
    const n = this.n, nb = this.nb, B = BLOCK, w = this.w;
    const iS = (b % nb) * B, jS = ((b / nb) | 0) * B, iE = Math.min(n, iS + B), jE = Math.min(n, jS + B);
    let d = 0;
    for (let j = jS; j < jE; j++) for (let k = j * n + iS, ke = j * n + iE; k < ke; k++) if (w[k] > d) d = w[k];
    return d;
  }

  clearEdges(b) {
    const n = this.n, nb = this.nb, B = BLOCK;
    const iS = (b % nb) * B, jS = ((b / nb) | 0) * B, iE = Math.min(n, iS + B), jE = Math.min(n, jS + B);
    for (let j = jS; j < jE; j++) {
      const k0 = j * n + iS, k1 = j * n + iE;
      this.ux.fill(0, k0, k1); this.uz.fill(0, k0, k1); this.fx.fill(0, k0, k1); this.fz.fill(0, k0, k1);
    }
  }

  // a block leaves the simulated region: its water stops where it is
  releaseBlock(b) {
    const n = this.n, nb = this.nb, B = BLOCK;
    const iS = (b % nb) * B, jS = ((b / nb) | 0) * B, iE = Math.min(n, iS + B), jE = Math.min(n, jS + B);
    const { ux, uz, fx, fz, vx, vz, sed, h } = this;
    let changed = false, sand = false;
    for (let j = jS; j < jE; j++) for (let k = j * n + iS, ke = j * n + iE; k < ke; k++) {
      ux[k] = 0; uz[k] = 0; fx[k] = 0; fz[k] = 0;
      if (vx[k] !== 0 || vz[k] !== 0) { vx[k] = 0; vz[k] = 0; changed = true; }
      if (sed[k] > 0) { h[k] += sed[k]; this.cover(k, this.sedMat[k], sed[k]); sed[k] = 0; sand = true; }
    }
    if (changed) this.wdirty[b] = 1;
    if (sand) { this.dirty[b] = 1; this.awake[b] = 1; }
  }

  sleepWater() {
    const prevR = this.prevR, NB = this.nb * this.nb;
    for (let b = 0; b < NB; b++) if (prevR[b]) this.releaseBlock(b);
    prevR.fill(0);
    this.wake.fill(0);
    this.act.fill(0);
    this.maxU = 0;
    this.waterOn = false;
  }

  // Moisture dries slowly and wicks a little into drier neighbours. One row of blocks is
  // handled each frame, so the cost is spread out instead of landing on one frame.
  stepMoisture(dt) {
    const n = this.n, m = this.m, w = this.w, nb = this.nb, B = BLOCK, mat = this.mat;
    const bj = this.frame % nb;
    const visit = Math.floor(this.frame / nb);
    const el = dt * nb; // time since this row was last visited
    const dry = 0.0007 * el; // soaked sand stays wet for about twenty minutes, like a real sandbox
    const j0 = bj * B, j1 = Math.min(n, j0 + B);
    let total = 0;
    for (let k = j0 * n, ke = j1 * n; k < ke; k++) {
      const v = m[k];
      if (v <= 0) continue;
      // gravel dries fast, soil slowly, clay very slowly
      if (w[k] <= 0) { const d = dry * G_DRY[mat[k]]; m[k] = v > d ? v - d : 0; }
      else m[k] = 1; // under a puddle stays soaked
      total += m[k];
    }
    if (total > 0) {
      // a little wicking into neighbours so wet edges blur
      const g = Math.min(0.025, 0.02 * el);
      for (let j = Math.max(1, j0); j < Math.min(n - 1, j1); j++) {
        for (let i = 1, k = j * n + 1; i < n - 1; i++, k++) {
          const v = m[k];
          if (v <= 0.02) continue;
          const share = v * g;
          let given = 0;
          if (m[k + 1] < v) { m[k + 1] += share; given += share; }
          if (m[k - 1] < v) { m[k - 1] += share; given += share; }
          if (m[k + n] < v) { m[k + n] += share; given += share; }
          if (m[k - n] < v) { m[k - n] += share; given += share; }
          m[k] = v - given;
        }
      }
      // drying lowers the resting angle, so piles may slump: redraw and wake damp blocks now and then
      if (visit % 4 === 0 || visit % 10 === 0) {
        for (let bi = 0; bi < nb; bi++) {
          let any = false;
          const i0 = bi * B, i1 = Math.min(n, i0 + B);
          for (let j = j0; j < j1 && !any; j++) for (let k = j * n + i0, ke = j * n + i1; k < ke; k++) if (m[k] > 0.01) { any = true; break; }
          if (!any) continue;
          if (visit % 4 === 0) this.dirty[bj * nb + bi] = 1;
          if (visit % 10 === 0) this.awake[bj * nb + bi] = 1;
        }
      }
    }
    this.moistBand[bj] = total;
    let t = 0;
    for (let q = 0; q < nb; q++) t += this.moistBand[q];
    this.moistTotal = t;
  }

  // recompute the per-block water bookkeeping from w (after loading or clearing)
  resetWaterState() {
    const n = this.n, nb = this.nb, B = BLOCK, NB = nb * nb, w = this.w;
    for (const a of [this.ux, this.uz, this.fx, this.fz, this.vx, this.vz]) a.fill(0);
    this.wake.fill(0); this.prevR.fill(0); this.inR.fill(0); this.act.fill(0);
    this.blockW.fill(0); this.wetBlock.fill(0);
    let t = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = w[j * n + i];
      if (v <= 0) continue;
      const b = ((j / B) | 0) * nb + ((i / B) | 0);
      this.blockW[b] += v; this.wetBlock[b] = 1; t += v;
    }
    for (let b = 0; b < NB; b++) if (this.wetBlock[b]) this.wake[b] = W_WAKE;
    this.waterTotal = t;
    this.waterOn = t > 0;
    this.maxD = 0; this.maxU = 0;
    for (let k = 0; k < w.length; k++) if (w[k] > this.maxD) this.maxD = w[k];
  }

  totalSand() { let s = 0; for (let k = 0; k < this.h.length; k++) s += this.h[k] + this.sed[k]; return s; }
  busy() {
    if (this.waterOn) return true;
    for (let b = 0; b < this.awake.length; b++) if (this.awake[b]) return true;
    return false;
  }

  // ---------- save / load ----------
  serialize() {
    const N = this.n * this.n;
    const hq = new Uint16Array(N), mq = new Uint8Array(N);
    for (let k = 0; k < N; k++) { hq[k] = Math.min(65535, Math.round((this.h[k] + this.sed[k]) * 4000)); mq[k] = Math.round(this.m[k] * 255); }
    const wq = new Uint16Array(N);
    let anyW = false;
    for (let k = 0; k < N; k++) { wq[k] = Math.min(65535, Math.round(this.w[k] * 8000)); if (wq[k]) anyW = true; }
    const o = { n: this.n, size: this.size, h: b64(new Uint8Array(hq.buffer)), m: b64(mq) };
    if (anyW) o.w = b64(new Uint8Array(wq.buffer));
    o.g = b64(rleEncode(this.mat));   // kinds of ground: big patches, so a run-length list stays small
    // the second layer, only when some cell has one: the kind under it and how thick the top is
    let layered = false;
    for (let k = 0; k < N; k++) if (this.under[k] !== this.mat[k]) { layered = true; break; }
    if (layered) {
      const tq = new Uint16Array(N);
      for (let k = 0; k < N; k++) tq[k] = this.under[k] === this.mat[k] ? 0 : Math.max(1, Math.min(65535, Math.round(this.top[k] * 4000)));
      o.u = b64(rleEncode(this.under));
      o.t = b64(new Uint8Array(tq.buffer));
    }
    return o;
  }
  deserialize(o) {
    if (!o || o.n !== this.n || o.size !== this.size) return false;
    const hb = unb64(o.h), mb = unb64(o.m);
    const N = this.n * this.n;
    if (hb.length !== N * 2 || mb.length !== N) return false;
    const hq = new Uint16Array(hb.buffer, hb.byteOffset, N);
    for (let k = 0; k < N; k++) { this.h[k] = hq[k] / 4000; this.m[k] = mb[k] / 255; this.w[k] = 0; }
    this.sed.fill(0);
    if (o.w) {
      const wb = unb64(o.w);
      if (wb.length === N * 2) {
        const wq = new Uint16Array(wb.buffer, wb.byteOffset, N);
        for (let k = 0; k < N; k++) this.w[k] = wq[k] / 8000;
      }
    }
    // a save from before there were kinds of ground gets the starting patches (the shape of its sand is kept)
    if (!(o.g && rleDecode(unb64(o.g), this.mat))) this.paintGround(false);
    this.under.set(this.mat); this.top.fill(0); this.fresh.fill(0);
    if (o.u && o.t) {
      const tb = unb64(o.t), u = new Uint8Array(N);
      if (tb.length === N * 2 && rleDecode(unb64(o.u), u)) {
        const tq = new Uint16Array(tb.buffer, tb.byteOffset, N);
        for (let k = 0; k < N; k++) if (u[k] !== this.mat[k] && tq[k]) { this.under[k] = u[k]; this.top[k] = tq[k] / 4000; }
      }
    }
    this.sedMat.fill(0);
    this.resetWaterState();
    this.awake.fill(1);
    this.dirty.fill(1);
    return true;
  }
}

// run-length list of a byte array: value, run length (1..255), value, run length, ...
function rleEncode(a) {
  const out = [];
  for (let k = 0; k < a.length;) {
    const v = a[k];
    let r = 1;
    while (k + r < a.length && r < 255 && a[k + r] === v) r++;
    out.push(v, r);
    k += r;
  }
  return Uint8Array.from(out);
}
// fills dst from a run-length list; false (dst left alone) unless it is exactly the right size with valid kinds
function rleDecode(src, dst) {
  let total = 0;
  for (let q = 0; q + 1 < src.length; q += 2) { if (src[q] >= GROUND.length) return false; total += src[q + 1]; }
  if (total !== dst.length || src.length % 2) return false;
  for (let q = 0, k = 0; q < src.length; q += 2) { dst.fill(src[q], k, k + src[q + 1]); k += src[q + 1]; }
  return true;
}

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(str) {
  const s = atob(str);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
