// Route planning for wheeled machines: a small search over forward and reverse arcs (hybrid A*), so a truck
// picks the way a driver would: pull forward, back up on the right lock, three-point turn, reverse into a spot.
// The moves copy Machine.moveBy exactly (forward: the rear axle follows the arc; backing: the centre does),
// so a planned route replays on the sand the way it was planned.
import { feet, obstacleDiscs } from './contact.js';

const STEP = 0.7, SUB = 4, CELL = 0.45, NH = 32, MAX_EXP = 7000;
const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; return a < 0 ? a + Math.PI : a - Math.PI; };

// one move of signed length d with heading change d*k, from (x, z, h), exactly as moveBy does it in small slices
export function advance(x, z, h, d, k, pivot, slices = SUB) {
  const pz = d > 0 ? pivot : 0, sd = d / slices;
  // each slice starts at the heading the last one ended on, so its sine and cosine carry over (four calls a slice, not six)
  let sh = Math.sin(h), ch = Math.cos(h);
  for (let i = 0; i < slices; i++) {
    const dh = sd * k, nh = h + dh, mh = h + dh / 2;
    const snh = Math.sin(nh), cnh = Math.cos(nh);
    x += sh * pz + Math.sin(mh) * sd - snh * pz;
    z += ch * pz + Math.cos(mh) * sd - cnh * pz;
    h = nh; sh = snh; ch = cnh;
  }
  return [x, z, wrap(h)];
}

class Heap {
  constructor() { this.a = []; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; } a[i] = n; }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && a[c + 1].f < a[c].f) c++; if (a[c].f >= last.f) break; a[i] = a[c]; i = c; }
      a[i] = last;
    }
    return top;
  }
  get size() { return this.a.length; }
}

let seen = null, seenSize = 0, stamp = 1;

// m: the machine; goal: { x, z } plus one of
//   rear: { x, z, reach }  the point `reach` behind the centre must land on (x, z), arriving in reverse
//   face: heading to arrive at (within 0.25), arriving forward
// returns [{ d, k, x, z, h }] moves (d signed), or null when no way was found (routeSearch: the generator's return value)
export function planRoute(m, goal, opts = {}) {
  const it = routeSearch(m, goal, opts);
  let r;
  do r = it.next(); while (!r.done);
  return r.value;
}
// the same search, a slice at a time: it yields every few hundred steps, so a long plan spreads over a few frames
export function* routeSearch(m, goal, opts = {}) {
  const S = m.spec, R = S.turnR, pivot = S.pivot || 0, lim = opts.lim;
  const p = m.root.position;
  const tol = Math.max(0.3, goal.tol || 0.3);
  // every other machine's footprint, the crane's footing and the big props as circles (contact.js), a little wider than
  // when driving so routes keep a sensible gap; the machine's own footprint as it is now (a low bucket included)
  const obs = obstacleDiscs(m);
  const discs = feet(m).map((d) => d.slice());
  // pen is asked about every step tried, and most obstacles are nowhere near: a first pass picks the ones within
  // reach of any of the machine's circles (by the machine's middle), and only those are checked circle by circle.
  // They are summed in the same order as before, so the answer is exactly the same.
  let reachD = 0, reachR = 0;
  for (const [za, ra, xa] of discs) { reachD = Math.max(reachD, Math.hypot(za, xa)); reachR = Math.max(reachR, ra); }
  const near = new Int32Array(obs.length / 3);
  const pen = (x, z, h) => {
    let s = 0, nn = 0;
    for (let j = 0; j < obs.length; j += 3) {
      const l = reachD + reachR + obs[j + 2] + 0.19;
      if (Math.abs(x - obs[j]) <= l && Math.abs(z - obs[j + 1]) <= l) near[nn++] = j;
    }
    if (!nn) return s;
    const sh = Math.sin(h), ch = Math.cos(h);
    for (const [za, ra, xa] of discs) {
      const ax = x + sh * za + ch * xa, az = z + ch * za - sh * xa;
      for (let q = 0; q < nn; q++) {
        const j = near[q];
        const l = ra + obs[j + 2] + 0.18, dx = ax - obs[j], dz = az - obs[j + 1];
        if (Math.abs(dx) > l || Math.abs(dz) > l) continue;
        const d = Math.hypot(dx, dz);
        if (d < l) s += l - d;
      }
    }
    return s;
  };
  const inside = (x, z) => x >= -lim && x <= lim && z >= -lim && z <= lim;

  const rear = goal.rear, face = goal.face;
  const gx = rear ? rear.x : goal.x, gz = rear ? rear.z : goal.z;
  const reach = rear ? rear.reach : 0;
  // backing into a spot means really backing in: the last reverse run is a couple of metres, unless it starts right there
  const minRun = rear ? Math.min(2.0, Math.max(0, Math.hypot(p.x - Math.sin(m.heading) * rear.reach - rear.x, p.z - Math.cos(m.heading) * rear.reach - rear.z) - 0.6)) : 0;
  const atGoal = (x, z, h, dir, run = 99) => {
    if (rear) {
      if (dir > 0 || run < minRun - 1e-6) return false;
      return Math.hypot(x - Math.sin(h) * reach - gx, z - Math.cos(h) * reach - gz) < tol;
    }
    if (Math.hypot(x - gx, z - gz) >= tol) return false;
    if (face !== undefined) return dir > 0 && Math.abs(wrap(face - h)) < 0.25;
    return true;
  };
  // rough cost to go: straight-line distance, plus the turning a goal heading still needs
  const heur = (x, z, h) => {
    if (rear) {
      const d = Math.hypot(x - gx, z - gz);
      // must end with the tail toward the spot: a truck facing it still has to turn round
      const fx = Math.sin(h), fz = Math.cos(h);
      const facing = d > 0.01 ? ((gx - x) * fx + (gz - z) * fz) / d : -1;
      // (only near the spot: from far off, heading straight for it is right, the turning round comes at the end)
      const near = Math.min(1, Math.max(0, 1 - (d - reach - 2 * R) / 4));
      return Math.abs(d - reach) + (facing > 0.3 ? R * 0.8 * facing * near : 0);
    }
    let c = Math.hypot(x - gx, z - gz);
    if (face !== undefined) c += Math.abs(wrap(face - h)) * R * 0.5;
    return c;
  };

  // the table of tried spots covers the sandbox; on the preserve's big map (lim over 34) it covers 34 units round the start
  const L = Math.min(lim, 34), cx = lim > 34 ? Math.round(p.x) : 0, cz = lim > 34 ? Math.round(p.z) : 0;
  const N = Math.ceil((2 * L + 2) / CELL), size = N * N * NH * 2;
  if (!seen || seenSize < size) { seen = new Uint32Array(size); seenSize = size; stamp = 1; }
  if (++stamp > 0xfffffff0) { seen.fill(0); stamp = 1; }
  const key = (x, z, h, dir) => {
    const i = Math.min(N - 1, Math.max(0, Math.floor((x - cx + L + 1) / CELL)));
    const j = Math.min(N - 1, Math.max(0, Math.floor((z - cz + L + 1) / CELL)));
    const a = ((Math.round(h / TAU * NH) % NH) + NH) % NH;
    return (((i * N + j) * NH + a) << 1) | (dir > 0 ? 1 : 0);
  };

  const ks = [0, 0.5 / R, -0.5 / R, 1 / R, -1 / R];
  const rearKs = [0, 0.25 / R, -0.25 / R, 0.5 / R, -0.5 / R, 0.75 / R, -0.75 / R, 1 / R, -1 / R];
  const revW = opts.revW ?? 1.35, flipC = opts.flipC ?? 1.6;
  // ground that slows wheels (mud, snow, soft or steep) costs extra, so a wheeled route bends round it (foreman.js)
  const F = m.fleet && m.fleet.foreman;
  const GC = opts.groundCost !== undefined ? opts.groundCost : F ? F.groundCost(m) : null;
  const start = { x: p.x, z: p.z, h: m.heading, g: 0, f: 0, dir: 0, k: 0, d: 0, run: 0, up: null, pen: pen(p.x, p.z, m.heading) };
  start.f = heur(start.x, start.z, start.h) * 1.4;
  const open = new Heap();
  open.push(start);
  let best = start, bestH = heur(start.x, start.z, start.h), exp = 0, found = null;

  // one constant arc from a node straight onto the goal (saves wandering round the last metre)
  const shot = (n) => {
    if (face !== undefined) return null;
    for (const dir of [1, -1]) {
      if (rear) {
        if (dir > 0) continue;
        // back onto the spot on one steady lock: try a few locks, and stop where the tail passes over the spot
        const had = n.dir < 0 ? n.run : 0;
        for (const k of rearKs) {
          let x = n.x, z = n.z, h = n.h, bestE = 1e9, bestL = 0, sh, ch;
          for (let L = 0.1; L <= 7.01; L += 0.1) {
            // advance(x, z, h, -0.1, k, 0, 1) written out: backing turns about the middle, so its pivot terms are zero and
            // drop out, and the heading's sine and cosine serve the tail's distance too (this loop runs thousands of times
            // a search; two calls a step instead of eight, and no new array)
            const dh = -0.1 * k, mh = h + dh / 2;
            x += Math.sin(mh) * -0.1; z += Math.cos(mh) * -0.1;
            h = wrap(h + dh); sh = Math.sin(h); ch = Math.cos(h);
            const e = Math.hypot(x - sh * reach - gx, z - ch * reach - gz);
            if (e < bestE) { bestE = e; bestL = L; } else if (e > bestE + 0.5) break;
          }
          if (bestE > tol * 0.8 || had + bestL < minRun) continue;
          const r = tryArc(n, -bestL, k);
          if (r) return r;
        }
        continue;
      }
      const dx = gx - n.x, dz = gz - n.z;
      const lx = dx * Math.cos(n.h) - dz * Math.sin(n.h), lz = dx * Math.sin(n.h) + dz * Math.cos(n.h);
      const L2 = lx * lx + lz * lz;
      if (L2 > 16 || lz * dir < 0.2) continue;
      // the arc through the goal tangent to the heading (curvature of the centre's path; near enough for the axle too)
      let k = 2 * lx / L2;
      if (Math.abs(k) > 1 / R) continue;
      const ang = Math.abs(k) > 1e-4 ? 2 * Math.asin(Math.min(1, Math.sqrt(L2) * Math.abs(k) / 2)) : 0;
      const L = Math.abs(k) > 1e-4 ? ang / Math.abs(k) : Math.sqrt(L2);
      const r = tryArc(n, dir * L, k);
      if (r) return r;
    }
    return null;
  };
  const tryArc = (n, d, k) => {
    const pieces = Math.max(1, Math.ceil(Math.abs(d) / 0.35));
    let x = n.x, z = n.z, h = n.h, pp = n.pen;
    for (let i = 0; i < pieces; i++) {
      [x, z, h] = advance(x, z, h, d / pieces, k, pivot, 2);
      if (!inside(x, z)) return null;
      const q = pen(x, z, h);
      if (q > pp + 1e-4 && q > 1e-3) return null;
      pp = q;
    }
    const dir = d > 0 ? 1 : -1;
    const run = n.dir === dir ? n.run + Math.abs(d) : Math.abs(d);
    if (!atGoal(x, z, h, dir, run)) return null;
    return { x, z, h, g: n.g + Math.abs(d), dir, k, d, up: n, pen: pp, run };
  };

  while (open.size && exp < (opts.maxExp || MAX_EXP)) {
    const n = open.pop();
    const nk = n.dir ? key(n.x, n.z, n.h, n.dir) : -1;
    if (nk >= 0) { if (seen[nk] === stamp) continue; seen[nk] = stamp; }
    exp++;
    if (exp % (opts.slice || 600) === 0) yield null;
    if (n !== start && atGoal(n.x, n.z, n.h, n.dir, n.run)) { found = n; break; }
    const hh = heur(n.x, n.z, n.h);
    if (hh < bestH) { bestH = hh; best = n; }
    if (hh < 4.5) { const s = shot(n); if (s) { found = s; break; } }
    for (const dir of [1, -1]) for (const k of ks) {
      const d = dir * STEP;
      const [x, z, h] = advance(n.x, n.z, n.h, d, k, pivot);   // heading change d*k
      if (!inside(x, z)) continue;
      const q = pen(x, z, h);
      if (q > n.pen + 1e-4 && q > 1e-3) continue;
      if (seen[key(x, z, h, dir)] === stamp) continue;
      // backing is fine for a few metres; a long way in reverse looks odd, so it costs more the further it goes
      const run = n.dir === dir ? n.run + STEP : STEP;
      if (dir < 0 && run > 10) continue;
      let g = n.g + STEP * (dir < 0 ? (run > 4.5 ? revW * 2.6 : revW) : 1) + Math.abs(k) * R * 0.08;
      if (GC) g += STEP * GC(x, z);
      if (n.dir && n.dir !== dir) g += flipC;
      // a steady hand on the wheel: swinging the steering from side to side costs, so routes come out smooth
      else if (n.dir) g += Math.abs(n.k - k) * R * 0.45;
      const hc = heur(x, z, h);
      const c = { x, z, h, g, f: g + hc * (hc > 10 ? 2.2 : 1.6), dir, k, d, up: n, pen: q, run };
      open.push(c);
    }
  }
  const end = found || (opts.partial ? best : null);
  if (!end || end === start) return null;
  const moves = [];
  for (let n = end; n && n.up; n = n.up) moves.push({ d: n.d, k: n.k, x: n.x, z: n.z, h: n.h });
  moves.reverse();
  // join runs of the same move into one longer move (smoother to follow)
  const out = [];
  for (const mv of moves) {
    const last = out[out.length - 1];
    if (last && Math.sign(last.d) === Math.sign(mv.d) && Math.abs(last.k - mv.k) < 1e-6) { last.d += mv.d; last.x = mv.x; last.z = mv.z; last.h = mv.h; }
    else out.push({ ...mv });
  }
  out.found = !!found; out.exp = exp;
  return out;
}
