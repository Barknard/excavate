// Draws the sand heightfield and the water on top of it.
import * as THREE from 'three';
import { BLOCK, WATER_PACE } from './sim.js';
import { toonGradient } from './toon.js';

const DRY = new THREE.Color('#efd59c');
const DAMP = new THREE.Color('#c29c62');
const SOAKED = new THREE.Color('#a17c4a');
const FLOOR = new THREE.Color('#7d98ab');

export class Terrain {
  constructor(sand) {
    this.sand = sand;
    const n = sand.n;
    const N = n * n;
    const pos = new Float32Array(N * 3), nrm = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = new Float32Array(N * 2);
    const half0 = sand.size / 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let [x, z] = sand.toWorld(i, j);
      // the outermost row reaches right to the wooden wall, so no gap shows at the edge
      if (i === 0) x = -half0; if (i === n - 1) x = half0;
      if (j === 0) z = -half0; if (j === n - 1) z = half0;
      pos[k * 3] = x; pos[k * 3 + 2] = z;
      uv[k * 2] = (x + half0) / sand.size; uv[k * 2 + 1] = 1 - (z + half0) / sand.size;
    }
    this.prevH = new Float32Array(N).fill(-1);
    const idx = new Uint32Array((n - 1) * (n - 1) * 6);
    let o = 0;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b;
      idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    // a little fixed grain so the sand never looks like plastic
    this.grain = new Float32Array(N);
    let s = 11;
    for (let k = 0; k < N; k++) { s = (s * 16807) % 2147483647; this.grain[k] = (s / 2147483647 - 0.5) * 0.07; }

    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.pos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(nrm, 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('normal', this.nrm);
    geo.setAttribute('color', this.col);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

    // track prints and finger marks live in a texture laid over the sand; they wear away where sand moves
    this.marksPx = 1024;
    this.marksCanvas = document.createElement('canvas');
    this.marksCanvas.width = this.marksCanvas.height = this.marksPx;
    this.mctx = this.marksCanvas.getContext('2d');
    if (this.mctx) { this.mctx.fillStyle = '#ffffff'; this.mctx.fillRect(0, 0, this.marksPx, this.marksPx); }
    this.marks = new THREE.CanvasTexture(this.marksCanvas);
    this.marks.colorSpace = THREE.SRGBColorSpace;
    this.marks.anisotropy = 4;
    this.marksDirty = 0;
    this.marksFade = 0;
    const half = sand.size / 2;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 0), half * 1.75);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(-half, -1, -half), new THREE.Vector3(half, 12, half));

    this.contour = { value: 1 };   // elevation lines on (1) or off (0)
    const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), map: this.marks });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vH;\nvarying vec2 vXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = transformed.y;\nvXZ = transformed.xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vH;\nvarying vec2 vXZ;\nuniform float uContour;\nfloat sandHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          // sand grains: a fine speckle fixed to the ground, a few darker and a few brighter grains
          float gs = sandHash(floor(vXZ * 34.0));
          float gs2 = sandHash(floor(vXZ * 13.0) + 7.0);
          gl_FragColor.rgb *= 0.965 + 0.05 * gs + 0.03 * gs2 + 0.06 * step(0.985, gs);
          // elevation lines: a thin one every 0.1 of height, a stronger one every 0.5
          float cv = vH * 10.0;
          float fw = max(fwidth(cv), 1e-4);
          float dd = abs(fract(cv + 0.5) - 0.5);
          float ln = 1.0 - smoothstep(fw * 0.5, fw * 1.6, dd);
          float cv5 = vH * 2.0;
          float fw5 = max(fwidth(cv5), 1e-4);
          float dd5 = abs(fract(cv5 + 0.5) - 0.5);
          float ln5 = 1.0 - smoothstep(fw5 * 0.8, fw5 * 2.4, dd5);
          float c = max(ln * 0.28, ln5 * 0.5) * smoothstep(0.02, 0.08, vH) * uContour;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.55, 0.42, 0.3), c);`);
      sh.uniforms.uContour = this.contour;
    };
    mat.customProgramCacheKey = () => 'sand-contours';
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;

    // water: same grid, its own see-through layer
    const wpos = new Float32Array(N * 3), wdep = new Float32Array(N);
    wpos.set(pos);
    const wgeo = new THREE.BufferGeometry();
    wgeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.wpos = new THREE.BufferAttribute(wpos, 3).setUsage(THREE.DynamicDrawUsage);
    this.wdep = new THREE.BufferAttribute(wdep, 1).setUsage(THREE.DynamicDrawUsage);
    // flow velocity of the water at each vertex (world units per second), so the surface can show the current
    this.wflow = new THREE.BufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage);
    wgeo.setAttribute('position', this.wpos);
    wgeo.setAttribute('depth', this.wdep);
    wgeo.setAttribute('flow', this.wflow);
    wgeo.boundingSphere = geo.boundingSphere.clone();
    this.waterUniforms = { uTime: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) } };
    const wmat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: `
        attribute float depth; attribute vec2 flow;
        varying float vD; varying vec3 vP; varying vec2 vF;
        void main(){ vD = depth; vP = position; vF = flow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform vec3 uTint;
        varying float vD; varying vec3 vP; varying vec2 vF;
        float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wNoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = wHash(i), b = wHash(i + vec2(1.0, 0.0)), c = wHash(i + vec2(0.0, 1.0)), d = wHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        // soft ripple pattern, about 0..1
        float wRip(vec2 p){ return wNoise(p) * 0.65 + wNoise(p * 2.3 + vec2(17.0, 5.0)) * 0.35; }
        void main(){
          if (vD < 0.004) discard;
          float sp = length(vF);
          float moving = smoothstep(0.04, 0.45, sp);
          vec3 shallow = vec3(0.56, 0.85, 0.90), deep = vec3(0.20, 0.52, 0.74);
          vec3 c = mix(shallow, deep, clamp(vD * 6.0, 0.0, 1.0));
          float edge = 1.0 - smoothstep(0.004, 0.035, vD);
          // still water: a slow soft glint, glassy in deep pools
          float rip = sin(vP.x * 7.0 + uTime * 1.3) * sin(vP.z * 6.0 - uTime * 1.1);
          c += vec3(0.07) * smoothstep(0.55, 0.95, rip) * (1.0 - edge) * (1.0 - moving);
          // running water: two copies of a ripple pattern carried downstream at half the water speed;
          // each restarts while the other is at full weight, and the blend keeps the contrast steady (no pulsing)
          float t0 = fract(uTime * 0.8), t1 = fract(uTime * 0.8 + 0.5);
          float k0 = 1.0 - abs(1.0 - 2.0 * t0), k1 = 1.0 - k0;
          vec2 p = vP.xz * 2.6;
          vec2 carry = vF * 1.625;              // pattern units moved over one 1.25 s cycle
          float n0 = wRip(p - carry * t0), n1 = wRip(p - carry * t1 + vec2(3.7, 1.9));
          float n = 0.5 + (n0 * k0 + n1 * k1 - 0.5) * inversesqrt(k0 * k0 + k1 * k1);
          c += vec3(0.10, 0.12, 0.12) * smoothstep(0.55, 0.85, n) * moving;
          c -= vec3(0.05, 0.04, 0.02) * (1.0 - smoothstep(0.15, 0.45, n)) * moving;
          // white water where it runs fast, broken up by the moving ripples
          float foam = smoothstep(0.55, 1.5, sp);
          float fm = foam * smoothstep(0.35, 0.75, n + foam * 0.3);
          // a lacy white rim of foam along every shore, busier where the water is running
          float lace = wNoise(vP.xz * 7.0 + vec2(uTime * 0.25, -uTime * 0.2)) * 0.6 + wNoise(vP.xz * 15.0 - uTime * 0.3) * 0.4;
          float shore = edge * smoothstep(0.42 - 0.12 * moving, 0.62 - 0.12 * moving, lace);
          float white = max(shore * 0.85, fm * 0.75);
          c = mix(c, vec3(0.96, 0.99, 1.0), white);
          // sparkles: tiny bright glints that wink on and off in open water (each lasts about a fifth of a second)
          vec2 sc = vP.xz * 9.0, ci = floor(sc);
          float ph = uTime * 4.0 + wHash(ci) * 9.0, life = fract(ph);
          float on = step(0.96, wHash(ci + mod(floor(ph), 61.0) * vec2(0.37, 1.71)));
          float dot2 = 1.0 - smoothstep(0.05, 0.22, length(fract(sc) - 0.5));
          float spark = on * dot2 * sin(life * 3.14159) * smoothstep(0.015, 0.05, vD) * (1.0 - fm);
          c = mix(c, vec3(1.0), spark * 0.85);
          float a = mix(0.55, 0.85, clamp(vD * 5.0, 0.0, 1.0));
          a = max(a, max(white, spark) * 0.92);
          gl_FragColor = vec4(c * uTint, a);
          #include <colorspace_fragment>
        }`,
    });
    this.water = new THREE.Mesh(wgeo, wmat);
    this.water.renderOrder = 2;
    this.water.visible = false;
    this.updateAll();
  }

  // ---- marks on the sand ----
  toPx(x, z) { const s = this.sand.size; return [(x + s / 2) / s * this.marksPx, (z + s / 2) / s * this.marksPx]; }

  // one track-shoe print: a short dark bar across the track
  stamp(x, z, heading, w, l, alpha = 0.32) {
    const c = this.mctx; if (!c) return;
    this.marksLive = 150;
    const [px, py] = this.toPx(x, z);
    const k = this.marksPx / this.sand.size;
    c.save();
    c.translate(px, py);
    c.rotate(-heading);
    c.fillStyle = `rgba(120, 92, 60, ${alpha})`;
    c.fillRect(-w * k / 2, -l * k / 2, w * k, l * k);
    c.restore();
    this.marksDirty++;
  }

  // a soft line, for the hand-drawn trench rim
  line(x0, z0, x1, z1, r, alpha = 0.12) {
    const c = this.mctx; if (!c) return;
    this.marksLive = 150;
    const [a, b] = this.toPx(x0, z0), [d, e] = this.toPx(x1, z1);
    c.strokeStyle = `rgba(120, 92, 60, ${alpha})`;
    c.lineWidth = r * 2 * this.marksPx / this.sand.size;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke();
    this.marksDirty++;
  }

  eraseCell(i, j) {
    const c = this.mctx; if (!c) return;
    const cell = this.marksPx / this.sand.n;
    c.fillStyle = '#ffffff';
    c.fillRect(i * cell - cell, j * cell - cell, cell * 3, cell * 3);
    this.marksDirty++;
  }

  clearMarks() {
    if (!this.mctx) return;
    this.mctx.fillStyle = '#ffffff'; this.mctx.fillRect(0, 0, this.marksPx, this.marksPx);
    this.prevH.fill(-1);
    this.marksDirty++;
  }

  // called every frame: old marks slowly wear away, and the texture is re-sent at most ten times a second
  updateMarks(dt) {
    this.marksFade += dt;
    this.marksLive = Math.max(0, (this.marksLive || 0) - dt);
    if (this.marksFade > 6 && this.mctx && this.marksLive > 0) {
      this.marksFade = 0;
      this.mctx.fillStyle = 'rgba(255,255,255,0.05)';
      this.mctx.fillRect(0, 0, this.marksPx, this.marksPx);
      this.marksDirty++;
    }
    this.marksClock = (this.marksClock || 0) + dt;
    if (this.marksDirty && this.marksClock > 0.15) { this.marks.needsUpdate = true; this.marksDirty = 0; this.marksClock = 0; return true; }
    return false;
  }

  updateAll() {
    this.sand.dirty.fill(1);
    this.update(true);
  }

  // refresh only the parts of the mesh whose sand changed
  update(force = false) {
    const s = this.sand, n = s.n, nb = s.nb, B = BLOCK;
    let rowMin = n, rowMax = -1;
    const h = s.h, m = s.m, w = s.w, dx = s.dx;
    const pos = this.pos.array, nrm = this.nrm.array, col = this.col.array;
    const wpos = this.wpos.array, wdep = this.wdep.array, wflow = this.wflow.array, vx = s.vx, vz = s.vz;
    let anyWater = false;
    const bands = this.bands || (this.bands = new Uint8Array(nb));
    bands.fill(0);
    for (let bj = 0; bj < nb; bj++) for (let bi = 0; bi < nb; bi++) {
      const b = bj * nb + bi;
      if (!s.dirty[b] && !force) continue;
      s.dirty[b] = 0;
      bands[bj] = 1;
      const j0 = Math.max(0, bj * B - 1), j1 = Math.min(n - 1, (bj + 1) * B);
      const i0 = Math.max(0, bi * B - 1), i1 = Math.min(n - 1, (bi + 1) * B);
      rowMin = Math.min(rowMin, j0); rowMax = Math.max(rowMax, j1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * n + i;
        const hk = h[k];
        pos[k * 3 + 1] = hk;
        const ph = this.prevH[k];
        if (ph >= 0 && Math.abs(hk - ph) > 0.035) { this.eraseCell(i, j); this.prevH[k] = hk; }
        else if (ph < 0) this.prevH[k] = hk;
        const hl = h[i > 0 ? k - 1 : k], hr = h[i < n - 1 ? k + 1 : k];
        const hd = h[j > 0 ? k - n : k], hu = h[j < n - 1 ? k + n : k];
        let nx = (hl - hr), ny = 2 * dx, nz = (hd - hu);
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        nrm[k * 3] = nx / l; nrm[k * 3 + 1] = ny / l; nrm[k * 3 + 2] = nz / l;
        // colour: dry to damp to soaked, with the blue floor showing through where dug to the bottom
        const mk = m[k];
        let r, g, bb;
        if (mk < 0.5) { const t = mk / 0.5; r = DRY.r + (DAMP.r - DRY.r) * t; g = DRY.g + (DAMP.g - DRY.g) * t; bb = DRY.b + (DAMP.b - DRY.b) * t; }
        else { const t = (mk - 0.5) / 0.5; r = DAMP.r + (SOAKED.r - DAMP.r) * t; g = DAMP.g + (SOAKED.g - DAMP.g) * t; bb = DAMP.b + (SOAKED.b - DAMP.b) * t; }
        const fl = hk < 0.06 ? 1 - hk / 0.06 : 0;
        const gr = 1 + this.grain[k];
        col[k * 3] = (r + (FLOOR.r - r) * fl) * gr;
        col[k * 3 + 1] = (g + (FLOOR.g - g) * fl) * gr;
        col[k * 3 + 2] = (bb + (FLOOR.b - bb) * fl) * gr;
        const wk = w[k];
        // hide dry vertices just under the sand so the water edge meets the sand cleanly
        wpos[k * 3 + 1] = wk > 0.004 ? hk + wk : hk - 0.03;
        wdep[k] = wk;
        if (vx) { wflow[k * 2] = vx[k] * WATER_PACE; wflow[k * 2 + 1] = vz[k] * WATER_PACE; }
        if (wk > 0.004) anyWater = true;
      }
    }
    if (rowMax >= rowMin) {
      // send the GPU only the bands of rows that changed (a digger at the top and a truck at the bottom are two small
      // uploads, not the whole sandbox between them)
      const arrs = [[this.pos, 3], [this.nrm, 3], [this.col, 3], [this.wpos, 3], [this.wdep, 1], [this.wflow, 2]];
      for (const [a] of arrs) { a.clearUpdateRanges(); a.needsUpdate = true; }
      for (let bj = 0; bj < nb; bj++) {
        if (!bands[bj]) continue;
        let e = bj; while (e + 1 < nb && bands[e + 1]) e++;
        const r0 = Math.max(0, bj * B - 1), r1 = Math.min(n - 1, (e + 1) * B);
        const start = r0 * n, count = (r1 - r0 + 1) * n;
        for (const [a, c] of arrs) a.addUpdateRange(start * c, count * c);
        bj = e;
      }
      if (anyWater) this.water.visible = true;
    }
    // water that moved over unchanged sand: refresh just the water layer (cheap; the sand stays as it is)
    const wd = s.wdirty;
    let wMin = n, wMax = -1;
    if (wd) for (let bj = 0; bj < nb; bj++) for (let bi = 0; bi < nb; bi++) {
      const b = bj * nb + bi;
      if (!wd[b]) continue;
      wd[b] = 0;
      const j0 = Math.max(0, bj * B - 1), j1 = Math.min(n - 1, (bj + 1) * B);
      const i0 = Math.max(0, bi * B - 1), i1 = Math.min(n - 1, (bi + 1) * B);
      wMin = Math.min(wMin, j0); wMax = Math.max(wMax, j1);
      for (let j = j0; j <= j1; j++) for (let i = i0, k = j * n + i0; i <= i1; i++, k++) {
        const wk = w[k];
        wpos[k * 3 + 1] = wk > 0.004 ? h[k] + wk : h[k] - 0.03;
        wdep[k] = wk;
        wflow[k * 2] = vx[k] * WATER_PACE; wflow[k * 2 + 1] = vz[k] * WATER_PACE;
        if (wk > 0.004) anyWater = true;
      }
    }
    if (wMax >= wMin) {
      const start = wMin * n, count = (wMax - wMin + 1) * n;
      for (const [a, c] of [[this.wpos, 3], [this.wdep, 1], [this.wflow, 2]]) {
        // ranges pile up only if frames go undrawn; then just send it all
        if (a.updateRanges.length > 8) { a.clearUpdateRanges(); a.addUpdateRange(0, a.array.length); }
        else a.addUpdateRange(start * c, count * c);
        a.needsUpdate = true;
      }
      if (anyWater) this.water.visible = true;
    }
    if (s.waterTotal <= 0 && this.water.visible && rowMax < rowMin && wMax < wMin) {
      // nothing changed and no water left anywhere
      this.water.visible = false;
    }
    if (s.waterOn || s.waterTotal > 0) this.water.visible = true;
    return rowMax >= rowMin || wMax >= wMin;
  }
}
