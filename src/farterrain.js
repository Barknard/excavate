// The Nature Preserve's far ground: every chunk of the map drawn from the coarse 0.5 unit grid (chunks.js), in one
// mesh and one draw call, with the sandbox's own toon material and ground colours (a copy of terrain.js's). Chunks
// whose detailed mesh is up in the sim window (windowterrain.js) are left out of it.
//
// Level of detail is picked per chunk through the index buffer alone (the vertices never change for it): full
// (every coarse point), a quarter (every second) or a sixteenth (every fourth), by how far the chunk is from what is
// on screen and by how many pixels a coarse cell covers at the zoom. Skirts hang down from every chunk's edges, so
// neighbours of different detail, and the window beside them, never show a crack.
import * as THREE from 'three';
import { CHUNK, CS, CN, NCX, NCZ, LX, LZ, MAP_X0, MAP_Z0 } from './chunks.js';
import { grainAt, queueRange } from './windowterrain.js';

const P = CN + 1;                // lattice points a chunk side (33)
const CG = P * P, CV = CG + 4 * P;
const NC = NCX * NCZ;
const SKIRT = 3;

export class FarTerrain {
  constructor(store, material) {
    this.store = store;
    const NV = NC * CV;
    const geo = new THREE.BufferGeometry();
    const dyn = (a, c, norm) => new THREE.BufferAttribute(a, c, norm).setUsage(THREE.DynamicDrawUsage);
    this.pos = dyn(new Float32Array(NV * 3), 3); this.nrm = dyn(new Float32Array(NV * 3), 3);
    this.col = dyn(new Float32Array(NV * 3), 3); this.gmat = dyn(new Uint8Array(NV * 4), 4, true);
    geo.setAttribute('position', this.pos); geo.setAttribute('normal', this.nrm); geo.setAttribute('color', this.col);
    geo.setAttribute('gmat', this.gmat);
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(NV * 2), 2));   // the marks map: one white pixel
    const maxIdx = NC * (CN * CN * 6 + 4 * CN * 12);
    this.idx = dyn(new Uint32Array(maxIdx), 1);
    geo.setIndex(this.idx);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(MAP_X0, -SKIRT - 2, MAP_Z0), new THREE.Vector3(MAP_X0 + NCX * CHUNK, (store.top || 12) + 2, MAP_Z0 + NCZ * CHUNK));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    // its own material: the window's toon ground with a blank marks map, pushed back a touch where the two overlap
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true; white.colorSpace = THREE.SRGBColorSpace;
    material.map = white;
    material.polygonOffset = true; material.polygonOffsetFactor = 1; material.polygonOffsetUnits = 2;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'far-terrain';
    this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false;
    this.built = new Int32Array(NC).fill(-1);   // the store version each chunk was built from
    this.hidden = new Uint8Array(NC);           // the window shows this chunk in detail
    this.step = new Uint8Array(NC);             // the detail each chunk is drawn at (1, 2, 4), as last indexed
    this.want = new Uint8Array(NC);
    this.showAll = false;                       // far views: every chunk, the window's too
    this.indexDirty = true;
    this.stats = { rebuilds: 0, indexed: 0, tris: 0 };
    for (let c = 0; c < NC; c++) this.buildChunk(c);
    this.pos.needsUpdate = this.nrm.needsUpdate = this.col.needsUpdate = this.gmat.needsUpdate = true;
  }

  // far views: draw every chunk here (the window's detailed meshes are put away)
  setShowAll(on) { if (this.showAll !== on) { this.showAll = on; this.indexDirty = true; } }

  // the window's detailed mesh of chunk (cx, cz) is up (shown) or gone
  setHidden(cx, cz, on) {
    const c = cz * NCX + cx;
    if (c < 0 || c >= NC || this.hidden[c] === (on ? 1 : 0)) return;
    this.hidden[c] = on ? 1 : 0; this.indexDirty = true;
  }

  buildChunk(c) {
    const S = this.store, H = S.H, W = S.W, K = S.K, M = S.M;
    const cx = c % NCX, cz = (c / NCX) | 0, q0 = cx * CN, r0 = cz * CN, base = c * CV;
    const pos = this.pos.array, nrm = this.nrm.array, col = this.col.array, ga = this.gmat.array;
    for (let b = 0; b < P; b++) for (let a = 0; a < P; a++) {
      const q = q0 + a, r = r0 + b, v = base + b * P + a, k = r * W + q;
      const y = H[k];
      pos[v * 3] = MAP_X0 + q * CS; pos[v * 3 + 1] = y; pos[v * 3 + 2] = MAP_Z0 + r * CS;
      const hl = H[q > 0 ? k - 1 : k], hr = H[q < LX ? k + 1 : k], hd = H[r > 0 ? k - W : k], hu = H[r < LZ ? k + W : k];
      let nx = (hl - hr) * 0.5, ny = CS, nz = (hd - hu) * 0.5;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nrm[v * 3] = nx / l; nrm[v * 3 + 1] = ny / l; nrm[v * 3 + 2] = nz / l;
      // the cell this corner starts (clamped on the map's far edges) gives its kind and wetness
      const cell = Math.min(r, LZ - 1) * LX + Math.min(q, LX - 1), g = K[cell];
      col[v * 3] = M[cell] / 255; col[v * 3 + 1] = y < 0.06 ? 1 - y / 0.06 : 0; col[v * 3 + 2] = grainAt(q * 4, r * 4);
      ga[v * 4] = g === 1 ? 255 : 0; ga[v * 4 + 1] = g === 2 ? 255 : 0; ga[v * 4 + 2] = g === 3 ? 255 : 0; ga[v * 4 + 3] = g === 2 ? 190 : 128;
    }
    for (let side = 0; side < 4; side++) for (let t = 0; t < P; t++) {
      const e = base + edge(side, t), s = base + CG + side * P + t;
      pos[s * 3] = pos[e * 3]; pos[s * 3 + 1] = pos[e * 3 + 1] - SKIRT; pos[s * 3 + 2] = pos[e * 3 + 2];
      for (let u = 0; u < 3; u++) { nrm[s * 3 + u] = nrm[e * 3 + u]; col[s * 3 + u] = col[e * 3 + u]; }
      for (let u = 0; u < 4; u++) ga[s * 4 + u] = ga[e * 4 + u];
    }
    this.built[c] = S.version[c];
  }

  // pick each chunk's detail and rebuild chunks whose coarse ground changed. view: { x, z, r } the patch of ground on
  // screen (centre and radius), ppu: pixels a world unit. Returns true when anything changed.
  update(view, ppu) {
    const S = this.store;
    let changed = false;
    // chunks whose coarse ground changed (their neighbours too: the corners on a shared edge belong to both),
    // one a frame (nine chunk builds, about 2 ms) so a slide that stores several chunks never lands in one frame
    let lo = -1, hi = -1, budget = 1;
    for (let c = 0; c < NC && budget > 0; c++) {
      if (this.built[c] === S.version[c]) continue;
      budget--;
      const cx = c % NCX, cz = (c / NCX) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= NCX || z >= NCZ) continue;
        const n = z * NCX + x;
        const keep = this.built[n];
        this.buildChunk(n);
        if (n !== c) this.built[n] = keep;   // a neighbour still redraws for its own changes
        lo = lo < 0 ? n : Math.min(lo, n); hi = Math.max(hi, n);
      }
      this.built[c] = S.version[c];
      this.stats.rebuilds++;
    }
    if (hi >= 0) {
      for (const [a, k] of [[this.pos, 3], [this.nrm, 3], [this.col, 3], [this.gmat, 4]]) {
        queueRange(a, lo * CV * k, (hi - lo + 1) * CV * k);
      }
      changed = true;
    }
    // detail: by the size of a coarse cell on screen, then coarser for chunks well off screen
    const px = CS * ppu, base = px >= 5 ? 1 : px >= 2.5 ? 2 : 4;
    for (let c = 0; c < NC; c++) {
      const cx = c % NCX, cz = (c / NCX) | 0;
      const mx = MAP_X0 + (cx + 0.5) * CHUNK, mz = MAP_Z0 + (cz + 0.5) * CHUNK;
      const off = Math.hypot(mx - view.x, mz - view.z) - view.r - CHUNK * 0.71;
      this.want[c] = off < CHUNK ? base : off < CHUNK * 3 ? Math.max(base, 2) : 4;
      if (this.want[c] !== this.step[c]) this.indexDirty = true;
    }
    if (this.indexDirty) { this.reindex(); changed = true; }
    return changed;
  }

  reindex() {
    const idx = this.idx.array;
    let o = 0;
    for (let c = 0; c < NC; c++) {
      const st = this.want[c];
      this.step[c] = st;
      if (this.hidden[c] && !this.showAll) continue;
      const base = c * CV;
      for (let b = 0; b < CN; b += st) for (let a = 0; a < CN; a += st) {
        const p = base + b * P + a, q = p + st, r = p + st * P, s = r + st;
        idx[o++] = p; idx[o++] = r; idx[o++] = q; idx[o++] = q; idx[o++] = r; idx[o++] = s;
      }
      for (let side = 0; side < 4; side++) for (let t = 0; t < CN; t += st) {
        const e0 = base + edge(side, t), e1 = base + edge(side, t + st), s0 = base + CG + side * P + t, s1 = s0 + st;
        idx[o++] = e0; idx[o++] = s0; idx[o++] = e1; idx[o++] = e1; idx[o++] = s0; idx[o++] = s1;
        idx[o++] = e0; idx[o++] = e1; idx[o++] = s0; idx[o++] = e1; idx[o++] = s1; idx[o++] = s0;
      }
    }
    this.idx.clearUpdateRanges(); this.idx.addUpdateRange(0, o); this.idx.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, o);
    this.mesh.visible = o > 0;
    this.indexDirty = false;
    this.stats.indexed++; this.stats.tris = o / 3;
  }
}

// lattice point t along edge side (0: low z row, 1: high z row, 2: low x column, 3: high x column)
function edge(side, t) {
  return side === 0 ? t : side === 1 ? (P - 1) * P + t : side === 2 ? t * P : t * P + P - 1;
}
