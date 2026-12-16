// Solid machines: they bump instead of driving through each other, and they look where they are going.
//
// Footprints. Every machine stands on a few circles along its body ([z, r, x] in its own frame: z forward, x to its
// right), fitted to the model; a loader's or skid steer's bucket and the excavator's bucket add circles while they hang
// low (a bucket raised over a truck's side does not count, so a digger can tip into a bed it stands beside), and so do
// a backhoe's stabiliser legs while they are down. The tower
// crane's footing and the big things lying on the sand (the two boulders, the log) are fixed obstacles.
//
//   feet(m)                    the footprint now: [[z, r, x], ...] (body first, then any low tool; m.nBody = body count)
//   overlapAt(m, x, z, h, gap) how far that footprint, put at (x, z, h), presses into everything else (summed over all
//                              pairs of circles, `gap` added to each pair); hit.who is then the deepest one
//   blocked(m, nx, nz, nh)     the move rule: a move may not press deeper in, except that turning on the spot may press up
//                              to TURN_TOL further (the bump below pushes it back out); moves that ease off always go
//   traffic(m, d, dt)          before a move: 0..1 of the speed to use. It looks ahead along the path, slows for whatever
//                              is there, and when two machines meet the one with the lower rank waits (rank: a load, a
//                              team job, the child's chosen machine go first); a waiting machine that is still in the
//                              other's way after a while backs off (m.giveWay is set: the machine's own code backs it up)
//   bump(m, who, speed)        a soft knock when a moving machine is stopped by something: a little jolt on the springs
//                              of both, a gentle "bonk" and a puff of dust (at most one per pair every couple of seconds)
//   standOff(m, o, bx, bz, ux, uz) how far from (bx, bz) along (ux, uz) m must stand, facing back, to clear o's body
//   settle(fleet, time, dt)    once a frame (the first machine to update calls it): any bodies that overlap are pushed
//                              apart, the heavier pushing the lighter more (Heft mass, load included); fixed things never
//                              move. Tools never push (a swinging arm does not shove a truck); idle machines are never
//                              touched once apart, so nothing jitters and the picture can go quiet.
//   obstacleDiscs(m, out)      every other footprint circle and fixed obstacle, flat [x, z, r, ...] (for route planning)
// Cheap enough for eleven machines on a 2019 iPad: every pair is first tested by bounding circles.
import { jolt } from './ride.js';
import { toolsInto, toolHit } from './hull.js';

export const GAP = 0.06;          // the gap a driving machine keeps from everything
const TURN_TOL = 0.12;            // turning on the spot may press this much deeper (summed, gap included)
const ASIDE_TOL = 0.3;            // moving aside for the machine that asked may graze it this much (summed, gap included)
const LOW = 1.2;                  // a bucket lower than this (above the machine's base) sweeps the ground
const LOOK = 2.4;                 // how far ahead a driving machine looks
const PUSH_MIN = 0.012;           // overlaps smaller than this are left alone (no jitter)
const PUSH_MAX = 0.09;            // the most a body is pushed in one frame (soft, not a snap)
const YIELD_BACK = 1.1;           // a machine that has waited this long and is still in the way pulls aside
const YIELD_MAX = 6;              // waiting for a crossing machine ends after this long

// bodies, fitted to the models (see the head comment): two or three circles as wide as the body along its length
const BODY = {
  excavator: [[0.62, 1.28, 0], [-0.62, 1.28, 0]],
  bulldozer: [[0.72, 1.2, 0], [-0.74, 1.2, 0]],
  loader: [[0.55, 1.1, 0], [-0.3, 1.1, 0], [-1.07, 1.1, 0]],
  skidsteer: [[0, 0.82, 0]],
  backhoe: [[1.35, 1.08, 0], [0.12, 1.08, 0], [-0.95, 1.06, 0], [-2.1, 0.72, 0]],
  grader: [[1.6, 0.92, 0], [0.42, 1.22, 0], [-1.18, 1.15, 0]],
  dumptruck: [[1.22, 1.14, 0], [0.06, 1.14, 0], [-1.1, 1.14, 0]],
  mixer: [[1.22, 1.14, 0], [0.06, 1.14, 0], [-1.1, 1.14, 0], [-2.45, 0.68, 0]],
  watertruck: [[1.24, 1.14, 0], [0, 1.14, 0], [-1.22, 1.14, 0]],
  flatbed: [[1.22, 1.14, 0], [0.06, 1.14, 0], [-1.1, 1.14, 0]],
  roller: [[0.46, 1.1, 0], [-0.62, 1.1, 0]],
  logtruck: [[1.22, 1.14, 0], [0.06, 1.14, 0], [-1.1, 1.14, 0]],
  rockbreaker: [[0.42, 0.92, 0], [-0.42, 0.92, 0]],
  snowplow: [[2.62, 1.25, 0], [1.22, 1.14, 0], [0.06, 1.14, 0], [-1.1, 1.14, 0]],
  // the tower crane's square footing (3 m a side): a circle on each quarter, so its corners count too
  crane: [[0.75, 1.06, 0.75], [0.75, 1.06, -0.75], [-0.75, 1.06, 0.75], [-0.75, 1.06, -0.75]],
};
// big props the machines go round (st 'out' only: one the crane is carrying is in the air): [x, r] along the prop's
// own x axis (the log lies along it)
const PROPS = { boulder: [[0, 0.72]], boulder2: [[0, 0.66]], log: [[-0.36, 0.3], [0.36, 0.3]] };

let FRAME = 1, lastTime = NaN;
export const hit = { who: null, depth: 0 };
export const frameNo = () => FRAME;   // the contact frame (bumped once a frame by settle)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------------ footprints
function body(m) {
  if (m._body) return m._body;
  let b = BODY[m.kind];
  if (!b) b = m.discs ? m.discs.map(([z, r, x]) => [z, r, x || 0]) : [[0, m.radius ?? 1.9, 0]];
  m._body = b.map((d) => d.slice());
  // nav (old callers), extras (toys nudged aside) and createFleet read m.discs: give them the fitted body
  if (!m.fixed) m.discs = m._body.map(([z, r]) => [z, r]);
  let R = 0;
  for (const [z, r, x] of m._body) R = Math.max(R, Math.hypot(z, x) + r);
  m._bodyR = R;
  return m._body;
}

export function feet(m) {
  if (m._feetF === FRAME && m._feet) return m._feet;
  const B = body(m), out = m._feet || (m._feet = []);
  out.length = 0;
  for (const d of B) out.push(d);
  m.nBody = B.length;
  let R = m._bodyR;
  // a bucket that hangs low sweeps the ground in front
  const T = m._tool || (m._tool = [[0, 0, 0], [0, 0, 0]]);
  if ((m.kind === 'loader' || m.kind === 'skidsteer') && m.spec && m.spec.L && typeof m.lipLocal === 'function' && m.armA !== undefined) {
    const L = m.spec.L, [lz, ly] = m.lipLocal(m.armA, m.tilt);
    if (ly < LOW) {
      const w = L.width, r = w / 4 + 0.04, z = lz - w * 0.2;
      T[0][0] = z; T[0][1] = r; T[0][2] = -w / 4;
      T[1][0] = z; T[1][1] = r; T[1][2] = w / 4;
      out.push(T[0], T[1]);
      R = Math.max(R, Math.hypot(z, w / 4) + r);
    }
  } else if (m.kind === 'backhoe' && m.stab > 0.3) {
    // a backhoe's stabiliser legs, put down beside its back wheels, stand out past its body: a truck parks clear of them
    T[0][0] = -1.35; T[0][1] = 0.3; T[0][2] = -1.02;
    T[1][0] = -1.35; T[1][1] = 0.3; T[1][2] = 1.02;
    out.push(T[0], T[1]);
    R = Math.max(R, Math.hypot(1.35, 1.02) + 0.3);
  } else if (m.kind === 'excavator' && m.pose && m.pose.y + 0.68 < LOW) {
    const p = m.pose, d = p.r - 0.1;
    T[0][0] = Math.cos(p.swing) * d; T[0][1] = 0.72; T[0][2] = Math.sin(p.swing) * d;
    out.push(T[0]);
    R = Math.max(R, d + 0.72);
  }
  m._reach = R;
  m._feetF = FRAME;
  return out;
}

// world circles of a machine at a pose, into a flat array (returns the count of numbers written)
function place(F, x, z, h, out, from = 0, n = F.length) {
  const s = Math.sin(h), c = Math.cos(h);
  let k = 0;
  for (let i = from; i < n; i++) {
    const d = F[i];
    out[k++] = x + s * d[0] + c * d[2]; out[k++] = z + c * d[0] - s * d[2]; out[k++] = d[1];
  }
  return k;
}

// Fresh pour (row 48, Eddie: "fresh pour is no-drive for every machine until it sets"): each cell of wet cement the
// pump lays is a no-drive spot for SET_S seconds. All of them together are one fixed pseudo prop (kind 'pour') in the
// props list below, so driving (blocked), route planning (obstacleDiscs) and spot picking go round it like a boulder.
//   freshPour(fleet, x, z)  a cell of fresh pour at (x, z) (its middle); poured again: the clock starts again
//   freshAt(fleet, x, z)    true while (x, z) is on a cell that has not set yet
export const SET_S = 45, POUR_R = 0.36;
const nowS = () => (globalThis.performance ? performance.now() : Date.now()) / 1000;
const pourKey = (x, z) => ((Math.round(x / 0.5) + 4096) << 13) | (Math.round(z / 0.5) + 4096);
export function freshPour(fleet, x, z) {
  if (!fleet) return;
  const F = fleet._fresh || (fleet._fresh = { cells: new Map(), dirty: true, next: Infinity, ob: null });
  F.cells.set(pourKey(x, z), { x, z, t: nowS() + SET_S });
  F.dirty = true;
}
export function freshAt(fleet, x, z) {
  const F = fleet && fleet._fresh, c = F && F.cells.get(pourKey(x, z));
  return !!c && c.t > nowS();
}
function freshProp(fleet) {
  const F = fleet._fresh;
  if (!F || !F.cells.size) return null;
  const t = nowS();
  if (t >= F.next) F.dirty = true;
  if (F.dirty) {
    F.dirty = false; F.next = Infinity;
    const o = F.ob || (F.ob = { prop: true, fixed: true, kind: 'pour', root: { position: { x: 0, z: 0 } }, heading: 0, radius: POUR_R, w: [] });
    let k = 0, sx = 0, sz = 0;
    for (const [key, c] of F.cells) {
      if (c.t <= t) { F.cells.delete(key); continue; }
      F.next = Math.min(F.next, c.t);
      o.w[k++] = c.x; o.w[k++] = c.z; o.w[k++] = POUR_R; sx += c.x; sz += c.z;
    }
    o.w.length = k;
    const n = k / 3;
    if (!n) return null;
    o.root.position.x = sx / n; o.root.position.z = sz / n;
    let ext = 0;
    for (let j = 0; j < k; j += 3) ext = Math.max(ext, Math.hypot(o.w[j] - o.root.position.x, o.w[j + 1] - o.root.position.z) + POUR_R);
    o.ext = Math.max(1, ext);
  }
  return F.cells.size ? F.ob : null;
}

// the fixed things lying out on the sand, once a frame: pseudo machines { root.position, radius, heading, prop }
let propF = -1;
const propList = [];
function props(fleet) {
  if (propF === FRAME) return propList;
  propF = FRAME;
  propList.length = 0;
  let ex = fleet._props;
  if (ex === undefined) { const cr = fleet.find((m) => m.kind === 'crane'); ex = cr ? cr.props : undefined; if (ex) fleet._props = ex; }
  if (fleet.obstacles) fleet.obstacles(propList);   // the Nature Preserve: standing trees and boulders near the machines
  const fp = freshProp(fleet);
  if (fp) propList.push(fp);
  if (!ex || !ex.toys) return propList;
  for (const t of ex.toys) {
    const P = t.discs || PROPS[t.k];   // a prop may carry its own discs (the preserve's boulders come in many sizes)
    if (!P || t.st !== 'out' || t.soft) continue;
    const o = t._ob || (t._ob = { prop: true, fixed: true, kind: t.k, toy: t, root: { position: { x: 0, z: 0 } }, heading: 0, radius: 0.8, w: [] });
    o.root.position.x = t.x; o.root.position.z = t.z;
    const cx = Math.cos(t.yaw), sx = -Math.sin(t.yaw);   // the prop's own x axis on the ground
    let k = 0, ext = 0;
    for (const [a, r] of P) { o.w[k++] = t.x + cx * a; o.w[k++] = t.z + sx * a; o.w[k++] = r; ext = Math.max(ext, Math.abs(a) + r); }
    o.w.length = k;
    o.radius = P.length > 1 ? 0.7 : P[0][1];
    o.ext = Math.max(1, ext);
    propList.push(o);
  }
  return propList;
}

const WA = new Float64Array(24), WB = new Float64Array(24);

// how far m's footprint at (x, z, h) presses into everything else, gap added to every pair
export function overlapAt(m, x, z, h, gap = 0, toolsOf = true) {
  const F = feet(m), n = place(F, x, z, h, WA), R = m._reach;
  let sum = 0, best = 0, who = null;
  const fleet = m.fleet || [];
  for (const o of fleet) {
    if (o === m || !o.root) continue;
    const op = o.root.position, Fo = feet(o);
    const lim = R + o._reach + gap, dx = op.x - x, dz = op.z - z;
    if (dx > lim || dx < -lim || dz > lim || dz < -lim || dx * dx + dz * dz > lim * lim) continue;
    const no = place(Fo, op.x, op.z, o.heading || 0, WB, 0, toolsOf ? Fo.length : o.nBody);
    let s = 0;
    for (let i = 0; i < n; i += 3) for (let j = 0; j < no; j += 3) {
      const l = WA[i + 2] + WB[j + 2] + gap, ex = WA[i] - WB[j], ez = WA[i + 1] - WB[j + 1];
      if (ex > l || ex < -l || ez > l || ez < -l) continue;
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d < l) s += l - d;
    }
    if (s > 0) { sum += s; if (s > best) { best = s; who = o; } }
  }
  for (const o of props(fleet)) {
    const op = o.root.position, lim = R + (o.ext || 1) + gap, dx = op.x - x, dz = op.z - z;
    if (dx > lim || dx < -lim || dz > lim || dz < -lim) continue;
    let s = 0;
    for (let i = 0; i < n; i += 3) for (let j = 0; j < o.w.length; j += 3) {
      const l = WA[i + 2] + o.w[j + 2] + gap, ex = WA[i] - o.w[j], ez = WA[i + 1] - o.w[j + 1];
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d < l) s += l - d;
    }
    if (s > 0) { sum += s; if (s > best) { best = s; who = o; } }
  }
  hit.who = who; hit.depth = best;
  return sum;
}

// the move rule (see the head comment); sets m.blocker to what is in the way
export function blocked(m, nx, nz, nh) {
  const p = m.root.position;
  const now = overlapAt(m, p.x, p.z, m.heading, GAP);
  const next = overlapAt(m, nx, nz, nh, GAP);
  if (next <= now + 1e-5) {
    // the bodies are clear: a tool standing out from a machine nearby (a backhoe's stabiliser, a mixer's chute, a
    // blade) must not go into this one's body either (hull.js)
    const tn = toolsInto(m, p.x, p.z, m.heading), tx = tn >= 0 ? toolsInto(m, nx, nz, nh) : 0;
    if (tx <= tn + 1e-4) return false;
    m.blocker = toolHit.who;
    return true;
  }
  const who = hit.who;
  // pressed on this frame (the preserve tips trees, cracks rocks); a machine too light for trees (the site pickup,
  // spareTrees) never pushes one: it stops and goes round
  if (who && who.prop && !(who.tree && (m.spareTrees || (m.spec && m.spec.spareTrees)))) { who.pressM = m; who.pressF = FRAME; }
  const dx = nx - p.x, dz = nz - p.z;
  if (dx * dx + dz * dz < 1e-6 && next <= TURN_TOL) return false;   // turning on the spot beside something
  // getting out of the way of the machine that radioed it (askAside): it may graze that one a little as it slides
  // along its side, or it could never leave (the asker stopped right against it)
  if (who && who === m._asideFrom && next <= ASIDE_TOL && typeof m.makingWay === 'function' && m.makingWay()) return false;
  m.blocker = who;
  return true;
}

// would m's body stand on o if it were at (x, z) facing h (any heading tried when h is undefined)? a goal like that
// is taken, not merely in the way
export function takenBy(m, o, x, z, h) {
  if (!o) return false;
  for (let k = 0; k < (h === undefined ? 4 : 1); k++) {
    overlapAt(m, x, z, h === undefined ? k * Math.PI / 4 : h, 0, false);
    if (hit.who !== o || hit.depth < 0.05) return false;
  }
  return true;
}

// ------------------------------------------------------------------ looking ahead
const rank = (m) => {
  let r = 0;
  if (m.load > 1 && m.capacity > 0) r += 4;
  if (m.job || m.helping || m.haulMate) r += 2;
  if (m.selected) r += 1;
  if (m.state === 'parking') r -= 1;
  const f = m.fleet ? m.fleet.indexOf(m) : 0;
  return r + f * 0.01;
};
const moving = (o) => !o.prop && FRAME - (o._movedF || -99) < 12;
export function moved(m) { m._movedF = FRAME; }
// nose to nose: m is stopped by o while o, driving somewhere, is stopped by m. 1: m has the lesser claim (it pulls
// aside), -1: m goes first (it waits for o to pull aside), 0: not a standoff
export function standoff(m, o) {
  if (!o || o.fixed || o.prop || o.blocker !== m || !o.drive || moving(o) || o.drive.giveWay || o.drive.hold) return 0;
  return rank(m) < rank(o) ? 1 : -1;
}
// standing still for a good while (or fixed): something that will still be there, not a machine passing by
export function settled(o) { return !o || o.fixed || o.prop || FRAME - (o._movedF || -999) > 90; }

// the nearest thing in the way within LOOK along the path (dir: +1 ahead, -1 backing; kap: curvature)
function ahead(m, dir, kap) {
  const p = m.root.position, h = m.heading;
  const F = feet(m), R = m._reach + LOOK;
  // anything near at all? (most of the time nothing is, and that costs one loop)
  let near = false;
  for (const o of m.fleet) {
    if (o === m || !o.root) continue;
    const op = o.root.position, Fo = feet(o), lim = R + o._reach;
    if (Math.abs(op.x - p.x) < lim && Math.abs(op.z - p.z) < lim) { near = true; break; }
  }
  if (!near) for (const o of props(m.fleet)) { const op = o.root.position, e = R + (o.ext || 1); if (Math.abs(op.x - p.x) < e && Math.abs(op.z - p.z) < e) { near = true; break; } }
  if (!near) return null;
  const base = overlapAt(m, p.x, p.z, h, 0.12);
  for (const s of [0.45, 0.9, 1.5, LOOK]) {
    const dh = kap * s * dir, mh = h + dh / 2;
    const q = overlapAt(m, p.x + Math.sin(mh) * s * dir, p.z + Math.cos(mh) * s * dir, h + dh, 0.12);
    if (q > base + 0.02 && hit.who) return { who: hit.who, dist: s };
  }
  return null;
}

// share of full speed for this frame's move; 0 = wait (giving way)
export function traffic(m, d, dh, dt) {
  if (m._trafF === FRAME) return m._traf;
  m._trafF = FRAME;
  const dir = d < 0 ? -1 : 1, kap = Math.abs(d) > 1e-6 ? dh / d : 0;
  const a = ahead(m, dir, kap);
  m._ahead = a;
  let k = 1;
  if (a) {
    k = clamp((a.dist - 0.2) / 1.6, 0.3, 1);
    const o = a.who;
    if (!o.prop && !o.fixed && moving(o) && o.waitFor !== m && !(lastTime < (m.yieldCool || 0)) && !(m.drive && m.drive.giveWay)) {
      const oa = o._ahead, headOn = !!(oa && oa.who === m && FRAME - (o._trafF || -9) < 4);
      if (headOn ? rank(m) < rank(o) : a.dist < 1.6) {
        m.waitFor = o; m.yieldT = (m.yieldT || 0) + dt;
        // face to face: the one with the lesser claim pulls over to the side and lets the other by (sideStep)
        if (headOn && m.yieldT > YIELD_BACK) { m.giveWay = { from: o, dir, f: FRAME }; m.yieldT = 0; m.yieldCool = lastTime + 4; }
        else if (m.yieldT > YIELD_MAX) { m.yieldT = 0; m.yieldCool = lastTime + 3; }
        m._traf = 0;
        return 0;
      }
    }
  }
  m.waitFor = null;
  m.yieldT = Math.max(0, (m.yieldT || 0) - dt);
  m._traf = k;
  return k;
}

// ------------------------------------------------------------------ stepping aside
// the way o is going: toward the spot it drives to (when that is a fair way off), else along its nose (or its tail,
// whichever points at `toward`)
function wayOf(o, toward) {
  const op = o.root.position, g = o.drive;
  if (g && g.x !== undefined) {
    const dx = g.x - op.x, dz = g.z - op.z, d = Math.hypot(dx, dz);
    if (d > 1.5) return [dx / d, dz / d];
  }
  let ux = Math.sin(o.heading || 0), uz = Math.cos(o.heading || 0);
  if (toward && (toward.x - op.x) * ux + (toward.z - op.z) * uz < 0) { ux = -ux; uz = -uz; }
  return [ux, uz];
}
const halfW = (m) => { let r = 0; for (const d of body(m)) r = Math.max(r, d[1] + Math.abs(d[2])); return r; };
// m's body at (x, z, h) against o's body slid along its way (s0 to s1 along (ux, uz), facing that way): clear?
// (m counts as the circle round its whole body: it may arrive there turned any way)
function clearOfPath(m, x, z, o, ux, uz, s0, s1) {
  const Fo = body(o), op = o.root.position, oh = Math.atan2(ux, uz), r = m._bodyR;
  for (let s = s0; s <= s1; s += 0.8) {
    const no = place(Fo, op.x + ux * s, op.z + uz * s, oh, WB);
    for (let j = 0; j < no; j += 3) {
      const l = r + WB[j + 2] + 0.15, ex = x - WB[j], ez = z - WB[j + 1];
      if (ex * ex + ez * ez < l * l) return false;
    }
  }
  return true;
}
// a spot for m to stand while o goes by: off to the side of o's way, on the side m already leans to (or the side of
// m's own goal), as near as is open; null when nothing is open. straight: m was standing about (makeWay), so first try
// a spot straight ahead of it or straight behind it (no turning, so nothing swings into o, which is right beside it);
// the answer's fifth entry is then true when that spot is behind it (back up to it)
export function sideStep(m, o, straight = false) {
  const p = m.root.position, op = o.root.position;
  const [ux, uz] = wayOf(o, p), nx = uz, nz = -ux;
  const along = (p.x - op.x) * ux + (p.z - op.z) * uz, lat = (p.x - op.x) * nx + (p.z - op.z) * nz;
  let pref = Math.sign(lat);
  if (Math.abs(lat) < 0.4) {
    const g = m.drive, gl = g && g.x !== undefined ? (g.x - op.x) * nx + (g.z - op.z) * nz : 0;
    pref = Math.abs(gl) > 0.5 ? Math.sign(gl) : (m.fleet ? m.fleet.indexOf(m) : 0) % 2 ? 1 : -1;
  }
  body(m);
  const C = m._bodyR + halfW(o) + 0.65, L = m.sand ? (m.sand.bound ?? m.sand.size / 2) - 1.9 : 1e9;
  const save = m._feet, sf = m._feetF;
  m._feet = m._body; m._feetF = FRAME; m._reach = m._bodyR; m.nBody = m._feet.length;   // a tool held up does not count
  let best = null, bc = Infinity;
  if (straight) {
    const fx = Math.sin(m.heading), fz = Math.cos(m.heading);
    for (const d of [2.2, -2.2, 3, -3, 4, -4, 5, -5]) {
      const x = p.x + fx * d, z = p.z + fz * d, c = Math.abs(d) - 1.5 + (d < 0 ? 0.2 : 0);
      if (c >= bc || x < -L || x > L || z < -L || z > L || wetAt(m, x, z)) continue;
      if (overlapAt(m, x, z, m.heading, GAP * 2, false) > 0) continue;
      if (!clearOfPath(m, x, z, o, ux, uz, 0, Math.max(along, 0) + 6)) continue;
      bc = c; best = [x, z, ux, uz, d < 0];
    }
  }
  for (const side of [pref, -pref]) for (const back of [0.6, 2, 3.6]) {
    const sl = side * Math.max(C, Math.abs(lat) + 0.3), sa = Math.max(along, 0) + back;
    const x = op.x + ux * sa + nx * sl, z = op.z + uz * sa + nz * sl;
    if (x < -L || x > L || z < -L || z > L) continue;
    const dd = Math.hypot(x - p.x, z - p.z), c = dd + (side === pref ? 0 : 2.5);
    if (c >= bc || dd > 5.2) continue;   // further than a short shuffle: better to wait where it is
    if (wetAt(m, x, z)) continue;   // never into the water
    if (overlapAt(m, x, z, m.heading, GAP * 2, false) > 0 || overlapAt(m, x, z, m.heading + 1.57, GAP * 2, false) > 0) continue;
    if (!clearOfPath(m, x, z, o, ux, uz, 0, sa + 4)) continue;
    bc = c; best = [x, z, ux, uz];
  }
  m._feet = save; m._feetF = sf === FRAME ? -1 : sf;
  return best;
}
// m pulled aside for o, which was going along (ux, uz): has o gone by (past m, well away, or stopped a moment)?
export function clearOf(m, o, ux, uz) {
  if (!o || !o.root) return true;
  if (FRAME - (o._movedF || -999) > 50) return true;
  const p = m.root.position, op = o.root.position, dx = op.x - p.x, dz = op.z - p.z;
  if (dx * ux + dz * uz > 0.5) return true;          // past: further along its way than m
  return dx * dx + dz * dz > (m._bodyR + o._bodyR + 5) ** 2;
}
// m is stopped by o, standing about with nothing to do (awake and idle, or asleep, or parked): m calls it on the
// walkie-talkie, o wakes if it has to, drives clear of m's way, and dozes off again there (its makeWay). Truthy while
// o is on its way: 2 while o is still busy getting out of the way for m (waking, or driving aside), so the caller can
// wait for it without counting that as another try; true for a few seconds after it got there.
export function askAside(m, o) {
  if (!o || o.fixed || o.prop || typeof o.makeWay !== 'function') return false;
  if (o._asideFor === m) {
    const busy = typeof o.makingWay === 'function' && o.makingWay();
    if (busy && lastTime - o._asideT < 16) return 2;
    if (lastTime - o._asideT < 5) return true;
  }
  if (!o.makeWay(m)) return false;
  o._asideFor = m; o._asideT = lastTime;
  if (m.fleet && m.fleet.radio) m.fleet.radio.event('aside', m, o);   // "scoot over, please" / "roger" (radio.js)
  return 2;
}
// water standing at (x, z) on m's ground (a machine pulling aside never parks in it)
function wetAt(m, x, z) {
  const s = m.sand;
  return !!(s && s.w && typeof s.sample === 'function' && s.inside(x, z) && s.sample(s.w, x, z) > 0.04);
}
// the giving way that traffic() asked of m, if it is fresh (taken once); passGiveWay hands it to o instead
export function takeGiveWay(m) {
  const g = m.giveWay;
  m.giveWay = null;
  return g && FRAME - g.f < 30 ? g : null;
}
export function passGiveWay(o, from) {
  if (o && o.root && !o.fixed) o.giveWay = { from, dir: 1, asked: true, f: FRAME };
}

// a point `d` straight back from the way it was going, as far as it is open (for giving way)
export function backOff(m, dir, d = 1.8) {
  const p = m.root.position, h = m.heading, s = -dir;
  let best = null;
  for (const L of [d, d * 0.6, d * 0.3]) {
    const x = p.x + Math.sin(h) * L * s, z = p.z + Math.cos(h) * L * s;
    if (overlapAt(m, x, z, h, GAP) <= overlapAt(m, p.x, p.z, h, GAP) + 1e-4) { best = [x, z]; break; }
  }
  return best;
}

// ------------------------------------------------------------------ standing beside
export function standOff(m, o, bx, bz, ux, uz, d0 = 1.2, d1 = 8) {
  const B = body(m), save = m._feet, sf = m._feetF;
  m._feet = B; m._feetF = FRAME; m._reach = m._bodyR; m.nBody = B.length;   // bucket raised: only the body counts
  const h = Math.atan2(-ux, -uz);
  let d = d0;
  for (; d < d1; d += 0.08) {
    const fl = m.fleet;
    m.fleet = [o];
    const q = overlapAt(m, bx + ux * d, bz + uz * d, h, GAP * 2, false);
    m.fleet = fl;
    if (q <= 0) break;
  }
  m._feet = save; m._feetF = sf === FRAME ? -1 : sf;
  return d;
}

// ------------------------------------------------------------------ the soft bump
const bumped = new Map();
let soundAt = -9;
function kick(m, x, z, s) {
  const R = m.ride;
  if (!R) return;
  // the contact point in the machine's frame: the body dips toward it and rocks a little
  const p = m.root.position, h = m.heading, dx = x - p.x, dz = z - p.z;
  const lz = dx * Math.sin(h) + dz * Math.cos(h), lx = dx * Math.cos(h) - dz * Math.sin(h);
  const l = Math.hypot(lx, lz) || 1, k = s / Math.sqrt((m.heft && m.heft.mass) || 1);
  jolt(R, -0.05 * k, 0.35 * k * lz / l, -0.3 * k * lx / l);
  m.quiet = false; m.restful = false; m.rideT = 0;
}
export function bump(m, o, speed, time) {
  if (!o || !(speed > 0.15)) return;
  const key = o.prop ? m.kind + '|' + o.kind : m.kind < o.kind ? m.kind + '|' + o.kind : o.kind + '|' + m.kind;
  const now = time ?? lastTime;
  const was = bumped.get(key);
  if (was !== undefined && now - was < 2.2) return;
  bumped.set(key, now);
  const s = clamp(speed / 1.6, 0.25, 1);
  const p = m.root.position, op = o.root.position;
  // where they touch: between the two, nearer the smaller one
  const x = (p.x + op.x) / 2, z = (p.z + op.z) / 2;
  kick(m, x, z, s);
  if (!o.prop && !o.fixed) kick(o, x, z, s * 0.7);
  const sand = m.sand, P = m.particles;
  if (P && P.dust && sand) P.dust({ x, y: (sand.inside(x, z) ? sand.heightAt(x, z) : 0) + 0.1, z }, 2 + ((s * 3) | 0));
  if (m.audio && typeof m.audio.bonk === 'function' && now - soundAt > 0.3 && !o.tree) { soundAt = now; m.audio.bonk(s, o.prop ? 0.75 : 1); }
}

// ------------------------------------------------------------------ pushing apart, once a frame
function mass(m) {
  if (m.fixed || m.prop) return Infinity;
  return (m.heft && m.heft.mass) || 1;
}
export function settle(fleet, time, dt) {
  if (!fleet || time === lastTime) return false;
  lastTime = time; FRAME++;
  let any = false;
  const n = fleet.length;
  for (let i = 0; i < n; i++) {
    const a = fleet[i];
    if (!a.root) continue;
    const Fa = feet(a), ap = a.root.position;
    for (let j = i + 1; j < n + 1; j++) {
      // j === n: the props, all at once (fixed)
      const list = j < n ? null : props(fleet);
      if (j === n && (a.fixed || !list.length)) continue;
      const others = j < n ? [fleet[j]] : list;
      for (const b of others) {
        if (!b.root || (a.fixed && b.fixed)) continue;
        const bp = b.root.position;
        let nb;
        if (b.prop) { nb = b.w.length; for (let k = 0; k < nb; k++) WB[k] = b.w[k]; }
        else {
          const Fb = feet(b), lim = a._bodyR + b._bodyR, dx = bp.x - ap.x, dz = bp.z - ap.z;
          if (dx > lim || dx < -lim || dz > lim || dz < -lim || dx * dx + dz * dz > lim * lim) continue;
          nb = place(Fb, bp.x, bp.z, b.heading || 0, WB, 0, b.nBody);
        }
        if (b.prop) { const lim = a._bodyR + (b.ext || 1), dx = bp.x - ap.x, dz = bp.z - ap.z; if (dx > lim || dx < -lim || dz > lim || dz < -lim) continue; }
        const na = place(Fa, ap.x, ap.z, a.heading || 0, WA, 0, a.nBody);
        // the deepest pair says how far; all of them together say which way
        let deep = 0, vx = 0, vz = 0;
        for (let p = 0; p < na; p += 3) for (let q = 0; q < nb; q += 3) {
          const ex = WA[p] - WB[q], ez = WA[p + 1] - WB[q + 1], l = WA[p + 2] + WB[q + 2];
          if (ex > l || ex < -l || ez > l || ez < -l) continue;
          const d = Math.sqrt(ex * ex + ez * ez), pen = l - d;
          if (pen <= 0) continue;
          if (pen > deep) deep = pen;
          const ux = d > 1e-5 ? ex / d : ap.x - bp.x || 1, uz = d > 1e-5 ? ez / d : ap.z - bp.z;
          vx += ux * pen; vz += uz * pen;
        }
        if (deep < PUSH_MIN) continue;
        const vl = Math.hypot(vx, vz);
        if (vl < 1e-6) { vx = 1; vz = 0; } else { vx /= vl; vz /= vl; }
        const ma = mass(a), mb = mass(b);
        const wa = mb === Infinity ? 1 : ma === Infinity ? 0 : mb / (ma + mb), wb = 1 - wa;
        const step = Math.min(deep + 0.004, PUSH_MAX);
        if (wa > 0) shove(a, vx * step * wa, vz * step * wa);
        if (wb > 0 && !b.prop) shove(b, -vx * step * wb, -vz * step * wb);
        any = true;
      }
    }
  }
  return any;
}
function shove(m, dx, dz) {
  const p = m.root.position, L = m.sand ? (m.sand.bound ?? m.sand.size / 2) - 1.75 : 1e9;
  p.x = clamp(p.x + dx, -L, L); p.z = clamp(p.z + dz, -L, L);
  m.quiet = false; m.restful = false; m.rideT = 0; m.gcheck = 0;
  if (m.drive && m.drive.route) m.drive.offPlan = true;
  if (typeof m.placeOnGround === 'function') m.placeOnGround(0.5);
}

// every other circle and fixed obstacle as flat [x, z, r, ...], for route planning
export function obstacleDiscs(m, out = []) {
  out.length = 0;
  for (const o of m.fleet || []) {
    if (o === m || !o.root) continue;
    const F = feet(o), op = o.root.position, s = Math.sin(o.heading || 0), c = Math.cos(o.heading || 0);
    for (const d of F) out.push(op.x + s * d[0] + c * d[2], op.z + c * d[0] - s * d[2], d[1]);
  }
  for (const o of props(m.fleet || [])) for (let k = 0; k < o.w.length; k++) out.push(o.w[k]);
  return out;
}
