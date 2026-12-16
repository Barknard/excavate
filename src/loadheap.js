// Row 78 (lane W): the sand in a bucket or a truck bed, drawn from what actually went into it.
//
// A load used to be one mesh scaled by how full it was, so every load looked the same. A LoadHeap is a small
// heightfield of sand in the container's own frame: each catch or scoop lays its sand where it landed (a peak there),
// the heap slumps to its kind's angle of repose (wet sand stands steeper and stays lumpy), every column keeps the
// colour of what lies on top (mixed kinds, damp patches), a swing or a bump slops it toward one side and over the lip,
// and a dump takes it from the lip end first so the rest slides down after it. One mesh, one draw call; nothing is made
// per frame (all arrays are pooled here), and the mesh is only rebuilt when the sand moved.
//
// The machine keeps its own load (the sand's true amount, as before); the heap follows it:
//   const heap = new LoadHeap({ w, l, nx, nz, cap, fullH, wallH, lip, floor })   in the container's frame:
//     x across (-w/2..w/2), z along (0..l), y up from the floor; cap: the machine's capacity (load units); fullH: the
//     heap's mean height when it holds cap; wallH: the sides' height (sand above it at an edge spills); lip: the end the
//     sand leaves by ('z0' or 'z1'); floor(x, z): the floor's height there (default flat 0)
//   parent.add(heap.mesh)
//   heap.hit(x, z)                            where the last grain or scoop landed (container frame), for the next add
//   heap.sync(load, moist, mat, tilt)         once a frame: adds what came in at the last hit, takes what left from the
//                                             lip end; tilt (radians, lip end down) slides it toward the lip first
//   heap.slosh(ax, az)                        before sync: the container's acceleration this frame (m/s2, its frame):
//                                             the heap leans away from it; returns the sand pushed over a wall (load
//                                             units, 0 most frames), where in heap.sx, heap.sz; the machine throws it
//                                             as grains and calls heap.poured(v) with what left its load
//   heap.surfaceAt(x, z)                      the sand's top there (container frame; -1e9 off the heap's area)
//   heap.pick(out)                            a column at the lip end that has sand (x into out.x), for a dump's stream
//   heap.draw()                               rebuilds the mesh if the sand moved (call after sync and slosh)

import * as THREE from 'three';
import { toonGradient } from './toon.js';
import { GROUND } from './materials.js';

const _c = new THREE.Color();
let MTL = null, SEEDS = 0;

export class LoadHeap {
  constructor(o) {
    this.w = o.w; this.l = o.l; this.nx = o.nx || 12; this.nz = o.nz || 16;
    this.cap = o.cap; this.fullH = o.fullH; this.wallH = o.wallH ?? 1e9; this.lip = o.lip || 'z0';
    this.floorFn = o.floor || null;
    const nx = this.nx, nz = this.nz, N = nx * nz;
    this.dx = this.w / nx; this.dz = this.l / nz;
    // a column of h (metres) holds h * per of load
    this.per = this.cap / (this.fullH * N);
    this.h = new Float32Array(N); this.fl = new Float32Array(N);
    this.col = new Float32Array(N * 3); this.wet = new Float32Array(N); this.lump = new Float32Array(N); this.tn = new Float32Array(N).fill(0.75); this.ch = new Float32Array(N);
    this.tmp = new Float32Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.fl[j * nx + i] = this.floorFn ? this.floorFn(this.cx(i), this.cz(j)) : 0;
    this.total = 0; this.hx = 0; this.hz = this.l / 2; this.hasHit = false;
    this.leanX = 0; this.leanZ = 0; this.sx = 0; this.sz = 0; this.owe = 0; this.gx0 = 0; this.gz0 = 0;
    this.dirty = true; this.rng = o.seed || (Math.imul(++SEEDS, 0x9e3779b1) | 1);   // (its own dice: the game's stay as they were)
    // the mesh: (nx+1) x (nz+1) corners
    const V = (nx + 1) * (nz + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint16Array(nx * nz * 6);
    let m = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx[m++] = a; idx[m++] = c; idx[m++] = b; idx[m++] = b; idx[m++] = c; idx[m++] = d;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    if (!MTL) MTL = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: toonGradient() });
    this.mesh = new THREE.Mesh(g, MTL);
    this.mesh.name = 'loadHeap'; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.cv = new Float32Array(V);   // corner heights (top of the sand, or under the floor where there is none)
  }

  cx(i) { return -this.w / 2 + (i + 0.5) * this.dx; }
  cz(j) { return (j + 0.5) * this.dz; }
  rnd() { let s = this.rng; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.rng = s; return ((s >>> 0) % 100000) / 100000; }

  hit(x, z) { this.hx = x; this.hz = z; this.hasHit = true; }

  // the angle of repose of what lies in a column: its kind's, steeper damp, slumping when soaked
  tanAt(q) { return this.tn[q]; }

  // lay vol (load units) of kind mat, moisture moist round (x, z): a cone, with lumps when damp
  add(vol, x, z, moist, mat) {
    if (!(vol > 0)) return;
    const nx = this.nx, nz = this.nz, g = GROUND[mat] || GROUND[0];
    const gc = g.gcol, h = moist < 0.35 ? gc[0] : moist < 0.75 ? gc[1] : gc[2];
    _c.set(h);
    const tn = 0.9 + this.rnd() * 0.2;
    // its kind's angle of repose for a fresh heap: dry, damp (steepest), soaked (slumps)
    const lo = g.loose || [34, 44, 30], ang = moist < 0.5 ? lo[0] + (lo[1] - lo[0]) * moist * 2 : lo[1] + (lo[2] - lo[1]) * Math.min(1, (moist - 0.5) * 2);
    const tA = Math.tan(ang * Math.PI / 180);
    // how far past that it holds before it gives (its cohesion: a dry sand bite keeps a soft hump, damp soil a lump)
    const cA = 0.012 * (g.coh || 2) * (0.5 + Math.min(1, moist) * 1.5);
    const r = Math.max(this.dx, this.dz) * (1.6 + this.rnd() * 1.4);
    const ci = (x + this.w / 2) / this.dx - 0.5, cj = z / this.dz - 0.5;
    const rc = Math.ceil(r / Math.min(this.dx, this.dz)) + 1;
    let sw = 0;
    const T = this.tmp;
    for (let j = Math.max(0, Math.floor(cj) - rc); j <= Math.min(nz - 1, Math.ceil(cj) + rc); j++) for (let i = Math.max(0, Math.floor(ci) - rc); i <= Math.min(nx - 1, Math.ceil(ci) + rc); i++) {
      const d = Math.hypot((i - ci) * this.dx, (j - cj) * this.dz) / r, q = j * nx + i;
      const wv = d < 1 ? (1 - d) * (0.75 + 0.5 * this.rnd()) : 0;
      T[q] = wv; sw += wv;
    }
    if (sw <= 0) { const i = Math.min(nx - 1, Math.max(0, Math.round(ci))), j = Math.min(nz - 1, Math.max(0, Math.round(cj))); T[j * nx + i] = 1; sw = 1; }
    const dh = vol / this.per;   // metres of column, summed over the cells
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i, wv = T[q]; if (!wv) continue;
      T[q] = 0;
      const a = dh * wv / sw, h0 = this.h[q], k = a / (h0 + a + 1e-6);
      this.h[q] = h0 + a;
      // the top takes the colour of what fell on it
      const c3 = q * 3;
      this.col[c3] += (_c.r * tn - this.col[c3]) * k; this.col[c3 + 1] += (_c.g * tn - this.col[c3 + 1]) * k; this.col[c3 + 2] += (_c.b * tn - this.col[c3 + 2]) * k;
      this.wet[q] += (moist - this.wet[q]) * k;
      this.tn[q] += (tA - this.tn[q]) * k; this.ch[q] += (cA - this.ch[q]) * k;
      // clods: a few centimetres in a dry load, fist-sized lumps in a wet one (each deposit its own)
      this.lump[q] = Math.min(0.025 + 0.07 * moist, this.lump[q] + a * (0.25 + moist) * this.rnd() * 3);
    }
    this.total += vol;
    this.dirty = true;
  }

  // take vol from the lip end (the columns nearest the lip first, across the row by how much each holds)
  take(vol) {
    const nx = this.nx, nz = this.nz;
    let left = Math.min(vol, this.total);
    this.total -= left;
    for (let r = 0; r < nz && left > 1e-9; r++) {
      const j = this.lip === 'z0' ? r : nz - 1 - r;
      let row = 0;
      for (let i = 0; i < nx; i++) row += this.h[j * nx + i];
      if (row <= 0) continue;
      const need = left / this.per, f = Math.min(1, need / row);
      for (let i = 0; i < nx; i++) { const q = j * nx + i; this.h[q] -= this.h[q] * f; if (this.h[q] < 1e-5) { this.h[q] = 0; this.lump[q] = 0; } }
      left -= row * f * this.per;
    }
    if (this.total < 1e-6) { this.total = 0; this.h.fill(0); this.lump.fill(0); }
    this.dirty = true;
  }

  // follow the machine's load: in at the last hit, out at the lip; tilt slides the heap toward the lip
  sync(load, moist, mat, tilt = 0) {
    if (this.owe > load) this.owe = load;
    const d = load - this.owe - this.total;
    if (d > 1e-4) {
      let x = this.hx, z = this.hz;
      if (!this.hasHit) { x = (this.rnd() - 0.5) * this.w * 0.5; z = this.l * (0.3 + this.rnd() * 0.4); }
      // (a little scatter round the hit: grains don't all land on one spot)
      this.add(d, x + (this.rnd() - 0.5) * this.dx * 2, z + (this.rnd() - 0.5) * this.dz * 2, moist, mat | 0);
      this.hasHit = false;
    } else if (d < -1e-4) this.take(-d);
    if (this.total <= 0) { this.mesh.visible = false; return; }
    const lz = this.lip === 'z0' ? -1 : 1;
    this.relax(tilt > 0.02 ? -lz * Math.tan(Math.min(tilt, 1.2)) : 0, this.leanX, this.leanZ);
  }

  // slump: sand higher than its angle of repose over a neighbour runs down into it (a few passes; less once still).
  // sz0: the floor's slope along z (the bed tipped), lx, lz: the lean from a push
  relax(sz0 = 0, lx = 0, lz = 0) {
    const nx = this.nx, nz = this.nz, H = this.h, F = this.fl;
    const gz = sz0 + lz, gx = lx;
    // still, and leaning no more than when it last settled: nothing to do
    if (!this.dirty && Math.abs(gz - this.gz0) < 0.01 && Math.abs(gx - this.gx0) < 0.01) return;
    this.gx0 = gx; this.gz0 = gz;
    let moved = 0;
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const q = j * nx + i; if (H[q] <= 0) continue;
        const t = this.tanAt(q);
        const top = F[q] + H[q] + this.lump[q] * 0.5;
        // to each lower neighbour (4 ways), what's over the slope it can hold
        for (let k = 0; k < 4; k++) {
          const ii = i + (k === 0 ? 1 : k === 1 ? -1 : 0), jj = j + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
          const p = jj * nx + ii, d = k < 2 ? this.dx : this.dz;
          const tilt = (k === 0 ? gx : k === 1 ? -gx : k === 2 ? gz : -gz) * d;   // the lean lowers the far side
          const drop = top - (F[p] + H[p] + this.lump[p] * 0.5) - tilt - t * d - this.ch[q];
          if (drop <= 1e-4) continue;
          const m = Math.min(H[q], drop * 0.25);
          if (m <= 0) continue;
          H[q] -= m; H[p] += m; moved += m;
          const kq = m / (H[p] + 1e-6), q3 = q * 3, p3 = p * 3;
          this.col[p3] += (this.col[q3] - this.col[p3]) * kq; this.col[p3 + 1] += (this.col[q3 + 1] - this.col[p3 + 1]) * kq; this.col[p3 + 2] += (this.col[q3 + 2] - this.col[p3 + 2]) * kq;
          this.wet[p] += (this.wet[q] - this.wet[p]) * kq; this.tn[p] += (this.tn[q] - this.tn[p]) * kq; this.ch[p] += (this.ch[q] - this.ch[p]) * kq;
        }
      }
    }
    if (moved > 1e-4) this.dirty = true;
  }

  // a push: the container's acceleration in its own frame (m/s2; braking is az < 0 along a forward +z). The heap leans
  // away from it (sand runs to the front on a hard stop, to the outside on a turn); what then stands over a wall at the
  // edge goes over it. Returns that sand (load units, 0 most frames); where it went over: heap.sx, heap.sz. The machine
  // throws it out as grains (grains.pourLoad) and calls heap.poured(v) with what actually left the load.
  slosh(ax, az) {
    this.leanX += (Math.max(-0.6, Math.min(0.6, ax / 9.8)) - this.leanX) * 0.3;
    this.leanZ += (Math.max(-0.6, Math.min(0.6, az / 9.8)) - this.leanZ) * 0.3;
    if (Math.abs(this.leanX) < 0.02) this.leanX = 0;
    if (Math.abs(this.leanZ) < 0.02) this.leanZ = 0;
    if (this.total <= 0 || (!this.leanX && !this.leanZ)) return 0;
    const nx = this.nx, nz = this.nz, H = this.h, F = this.fl;
    let out = 0, sx = 0, sz = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (i !== 0 && i !== nx - 1 && j !== 0 && j !== nz - 1) continue;
      const q = j * nx + i, over = F[q] + H[q] - this.wallH;
      if (over <= 0) continue;
      const m = Math.min(H[q], over * 0.5);
      H[q] -= m; out += m; sx += this.cx(i) * m; sz += this.cz(j) * m;
    }
    if (out <= 0) return 0;
    this.sx = sx / out; this.sz = sz / out;
    const v = out * this.per;
    this.total = Math.max(0, this.total - v);
    this.owe += v;
    this.dirty = true;
    return v;
  }
  // what of a spill actually left the machine's load (the rest leaves later; until then sync doesn't lay it back)
  poured(v) { this.owe = Math.max(0, this.owe - v); }

  surfaceAt(x, z) {
    const i = Math.floor((x + this.w / 2) / this.dx), j = Math.floor(z / this.dz);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1e9;
    const q = j * this.nx + i;
    return this.fl[q] + this.h[q];
  }

  pick(out) {
    const nx = this.nx, nz = this.nz;
    for (let r = 0; r < nz; r++) {
      const j = this.lip === 'z0' ? r : nz - 1 - r;
      let row = 0;
      for (let i = 0; i < nx; i++) row += this.h[j * nx + i];
      if (row <= 1e-5) continue;
      let u = this.rnd() * row;
      for (let i = 0; i < nx; i++) { u -= this.h[j * nx + i]; if (u <= 0) { out.x = this.cx(i) + (this.rnd() - 0.5) * this.dx; out.h = this.h[j * nx + i]; return true; } }
    }
    return false;
  }

  draw() {
    if (!this.dirty) return;
    this.dirty = false;
    const nx = this.nx, nz = this.nz, H = this.h, F = this.fl, L = this.lump, cv = this.cv;
    const g = this.mesh.geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array, col = g.attributes.color.array;
    let any = false;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      // the corner: mean of the sand round it; bare corners sit a little under the floor
      let s = 0, c = 0, f = 0, r = 0, gg = 0, b = 0, k = 0;
      for (let b2 = -1; b2 <= 0; b2++) for (let a2 = -1; a2 <= 0; a2++) {
        const ii = i + a2, jj = j + b2; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const q = jj * nx + ii; f += F[q]; k++;
        if (H[q] > 1e-4) { s += H[q] + L[q] * (0.5 + 0.5 * Math.sin(q * 12.9898) ); c++; r += this.col[q * 3]; gg += this.col[q * 3 + 1]; b += this.col[q * 3 + 2]; }
      }
      const v = j * (nx + 1) + i, fl = f / k;
      // a corner on the heap's edge (some neighbours bare) sits lower, so the heap's rim slopes to the floor
      cv[v] = c ? fl + s / k : fl - 0.03;
      if (c) any = true;
      pos[v * 3] = -this.w / 2 + i * this.dx; pos[v * 3 + 1] = cv[v]; pos[v * 3 + 2] = j * this.dz;
      if (c) { col[v * 3] = r / c; col[v * 3 + 1] = gg / c; col[v * 3 + 2] = b / c; }
    }
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const v = j * (nx + 1) + i;
      const hl = cv[i > 0 ? v - 1 : v], hr = cv[i < nx ? v + 1 : v], hd = cv[j > 0 ? v - nx - 1 : v], hu = cv[j < nz ? v + nx + 1 : v];
      const ax = hl - hr, az = hd - hu, ay = 2 * Math.min(this.dx, this.dz), l = Math.hypot(ax, ay, az);
      nor[v * 3] = ax / l; nor[v * 3 + 1] = ay / l; nor[v * 3 + 2] = az / l;
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; g.attributes.color.needsUpdate = true;
    this.mesh.visible = any;
  }
}
