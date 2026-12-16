// Clip watch: no machine part (an arm, a boom, a bucket, a blade) may sink into another machine's body.
// Used by tools/check.mjs (stage "clip") and by tests:
//   const W = clipWatch(X, THREE, hull)   (hull: the game's src/hull.js module)   each frame W.sample(t); then W.worst,
//   W.report() (the clips, the deepest first)
// Bodies: each machine's hulls (src/hull.js SOLIDS: its root, or a part that turns with the body, with its tools taken
// out), as columns on a fine grid (CELL), hollows like a truck's bed filled up to the lower of the walls round them.
// The columns are shrunk by TOL on every side and at both ends, so a part has to go TOL into a body, sideways or down,
// before it counts. Parts: the machine's tools (src/hull.js SOLIDS), as points across all their faces, carried with
// them as they move. A clip: a point of one machine's tool inside another machine's shrunk hull; its depth is how far it
// is from the nearer end of its column (plus TOL). Tools against tools are not checked (no body there).
export const TOL = 0.1;
const CELL = 0.1;

export function clipWatch(X, THREE, hull) {
  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
  const info = new Map();
  // a hull's columns, shrunk by TOL
  const shrunk = (obj, skip) => {
    const g = hull.gridOf(obj, skip, CELL, true);
    if (!g) return null;
    const { nx, nz, lo, hi } = g, r = Math.ceil(TOL / CELL), LO = new Float32Array(nx * nz), HI = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let a = -Infinity, b = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) { a = Infinity; b = -Infinity; continue; }
        const k = jj * nx + ii; a = Math.max(a, lo[k]); b = Math.min(b, hi[k]);
      }
      LO[j * nx + i] = a + TOL; HI[j * nx + i] = b - TOL;
    }
    return { ...g, obj, lo: LO, hi: HI };
  };
  const infoOf = (m) => {
    let I = info.get(m);
    if (I) return I;
    const [hs, ts] = hull.solidsOf(m);
    const skip = new Set([...hs, ...ts.map(([, o]) => o)]);
    m.root.updateMatrixWorld(true);
    const hulls = hs.map((o) => shrunk(o, skip)).filter(Boolean);
    const parts = ts.map(([name, o]) => {
      const P = hull.pointsOf(hull.meshesOf(o, skip), o, 0.12, true), seen = new Set(), pts = [];
      for (let i = 0; i < P.length; i += 3) {   // one point per 4 cm cube is plenty
        const key = Math.round(P[i] * 25) + ',' + Math.round(P[i + 1] * 25) + ',' + Math.round(P[i + 2] * 25);
        if (!seen.has(key)) { seen.add(key); pts.push(P[i], P[i + 1], P[i + 2]); }
      }
      return { name, obj: o, pts: new Float32Array(pts) };
    }).filter((p) => p.pts.length);
    I = { hulls, parts };
    info.set(m, I);
    return I;
  };

  const W = { worst: 0, at: null, clips: 0, frames: 0, list: new Map() };
  // one look at every machine now: the deepest clip this frame (W.worst, W.at: the deepest so far)
  W.sample = (t = 0) => {
    const F = X.fleet.filter((m) => m.root);
    let deepest = 0;
    W.frames++;
    for (const A of F) {
      const IA = infoOf(A);
      if (!IA.parts.length) continue;
      const pa = A.root.position;
      for (const B of F) {
        if (B === A) continue;
        const pb = B.root.position;
        if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > 16) continue;
        for (const H of infoOf(B).hulls) {
          _inv.copy(H.obj.matrixWorld).invert();
          for (const p of IA.parts) {
            if (!p.obj.visible) continue;
            _m.multiplyMatrices(_inv, p.obj.matrixWorld);
            const e = _m.elements, P = p.pts;
            let d = 0;
            for (let i = 0; i < P.length; i += 3) {
              const x = e[0] * P[i] + e[4] * P[i + 1] + e[8] * P[i + 2] + e[12];
              const i0 = Math.floor((x - H.x0) / CELL);
              if (i0 < 0 || i0 >= H.nx) continue;
              const z = e[2] * P[i] + e[6] * P[i + 1] + e[10] * P[i + 2] + e[14];
              const j0 = Math.floor((z - H.z0) / CELL);
              if (j0 < 0 || j0 >= H.nz) continue;
              const y = e[1] * P[i] + e[5] * P[i + 1] + e[9] * P[i + 2] + e[13], k = j0 * H.nx + i0;
              const dd = Math.min(y - H.lo[k], H.hi[k] - y);
              if (dd > d) d = dd;
            }
            if (d > 0) {
              const key = `${A.kind} ${p.name} in ${B.kind}`;
              W.clips++;
              const L = W.list.get(key) || { n: 0, worst: 0 };
              L.n++;
              if (d > L.worst) { L.worst = d; L.t = t; L.a = [+pa.x.toFixed(1), +pa.z.toFixed(1)]; L.b = [+pb.x.toFixed(1), +pb.z.toFixed(1)]; L.sa = A.state; L.sb = B.state; }
              W.list.set(key, L);
              if (d > deepest) deepest = d;
              if (d > W.worst) { W.worst = d; W.at = key; }
            }
          }
        }
      }
    }
    return deepest;
  };
  // the clips so far, the deepest first: "excavator bucket in dumptruck: 0.42 deep at 12.5 s (8 frames, ...)"
  W.report = () => [...W.list.entries()].sort((a, b) => b[1].worst - a[1].worst)
    .map(([k, L]) => `${k}: ${(L.worst + TOL).toFixed(2)} deep at ${L.t} s (${L.n} looks; ${L.a} ${L.sa} / ${L.b} ${L.sb})`);
  W.infoOf = infoOf;
  return W;
}
