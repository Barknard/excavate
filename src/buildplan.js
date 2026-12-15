// Quick build with the real machines: the plan. A tapped scene card (lake, road, hill, nature, castle, quarry) is laid
// out on the sand in front of the camera as a soft see-through "ghost" (dig here, pile here, road here, flatten here,
// water here, rocks here), and buildjob.js then sends the fleet to build it for real.
//
//   makePlan(sand, id, area, rnd) -> plan     the target: for every sand cell the scene touches, the height it should
//                                             end up at, its zone (lake, rim, road, ...), the kind of ground and water
//   plan.cells(zones, sel)                    the work-area cells (region.js grid, CELL units) of some zones:
//                                             sel 'cut' (too high now), 'fill' (too low now), 'all', 'water'
//   plan.curAt(c), plan.surfAt(c)             the sand (or sand and water) height of a work-area cell now
//   new Ghost(plan, parts, { fadeIn })       the see-through overlay; .mesh (add it to the scene), .update(dt, sand)
//                                             -> true while it changes, .refresh() after part or cell states change,
//                                             .shift(ox, oz, sand) (slid while the player drags it), .fadeOut(), .dispose()
//   area.rot (0 to 3)                         quarter turns of the scene (the player's turn button while placing)
//
// The shapes are the old quick-build scenes (build.js), made a little smaller and gentler so a fleet of toy machines
// can really dig, haul and shape them in a few minutes. Each scene cell says how its height is meant:
//   mode 1  level: base + S, the base being the mean height of all mode 1 cells now (a lake's water must be level);
//           f blends from the sand as it is (0) to the shape (1) at the edges
//   mode 2  on top of the ground as it is (smoothed): a hill sits on the dunes, a road follows them
//   mode 0  the height stays as it is (only the kind of ground may change: a meadow's soil)
import * as THREE from 'three';
import { Region, CELL } from './region.js';

export const SAND = 0, SOIL = 1, GRAVEL = 2, CLAY = 3;
const AX = Math.SQRT1_2, AZ = -Math.SQRT1_2;   // screen right, on the ground (as in main.js)
const BX = Math.SQRT1_2, BZ = Math.SQRT1_2;    // screen down, on the ground
const MARGIN = 2.2;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const bump = (x) => (x > -1 && x < 1 ? (1 - x * x) * (1 - x * x) : 0);
export const TOL = 0.1;   // a work-area cell this much too high (or too low) needs digging (or filling)

// the zones a scene cell can belong to (0: none)
export const Z = { lake: 1, rim: 2, heap: 3, road: 4, shoulder: 5, hill: 6, path: 7, borrow: 8, pond: 9, lip: 10,
  stream: 11, spring: 12, meadow: 13, keep: 14, tower: 15, moat: 16, ramp: 17, pit: 18 };

function plain(o) { o.S = 0; o.mode = 0; o.f = 1; o.z = 0; o.g = -1; o.u = -1; o.t = 0; o.m = -1; o.W = -Infinity; }

// ------------------------------------------------------------------ the scenes (work versions)
// make(ra, rb, rnd) -> { cell(a, b, o), props: [[kind, a, b]], trees, spring, rings }
const SCENES = {
  // a bowl with a clay bottom, a sandy rim round it, the dug sand heaped up behind it, rocks and a log on the shore
  lake(ra, rb, rnd) {
    const la = ra * 0.42, lb = rb * 0.4, D = clamp(0.11 * Math.min(la, lb), 0.36, 0.5);
    const p1 = rnd() * TAU, p2 = rnd() * TAU;
    const shore = (th) => 1 + 0.07 * Math.sin(3 * th + p1) + 0.04 * Math.sin(5 * th + p2);
    const WL = -0.12;
    const hb = -lb * 1.62, hr = clamp(0.2 * Math.min(ra, rb), 1.3, 2.0);   // the heap of dug sand, up the screen
    const at = (q, th) => [Math.cos(th) * la * q, Math.sin(th) * lb * q];
    const th0 = Math.PI * 0.3 + rnd() * 0.8;   // the rocks on the near side of the shore
    const props = [['rock', ...at(1.3 * shore(th0), th0)], ['log', ...at(1.36 * shore(th0 + 1.1), th0 + 1.1)], ['rock2', ...at(1.3 * shore(th0 - 1.2), th0 - 1.2)]];
    return {
      props,
      ring: (q) => { const out = []; for (let k = 0; k < 6; k++) { const th = k / 6 * TAU + p1; out.push(at(q * shore(th), th)); } return out; },
      cell(a, b, o) {
        plain(o);
        const th = Math.atan2(b / lb, a / la);
        const q = Math.hypot(a / la, b / lb) / shore(th);
        if (q < 1.38) {
          o.mode = 1; o.f = sstep(1.38, 1.12, q); o.z = q < 1 ? Z.lake : Z.rim;
          if (q < 1) { const s = 1 - q * q; o.S = -D * s * (0.75 + 0.25 * s); }
          o.S += 0.2 * bump((q - 1.15) / 0.3);
          o.g = SAND; o.u = SAND; o.m = 0.08;
          if (q < 0.93) { o.g = CLAY; o.u = SAND; o.t = 0.2; o.m = 1; }
          else if (q < 1.25) o.m = 0.45 * sstep(1.25, 0.95, q);
          if (q < 1.02 && o.S < WL) o.W = WL;
          return;
        }
        const qh = Math.hypot(a, b - hb) / hr;
        if (qh < 1) { o.mode = 2; o.z = Z.heap; o.S = 0.75 * (1 - qh * qh) ** 1.3; }
      },
    };
  },

  // a curving road across the view, a little raised: gravel on top, soil shoulders
  road(ra, rb, rnd) {
    const amp = rb * (0.18 + 0.1 * rnd()) * (rnd() < 0.5 ? -1 : 1), ph = (rnd() - 0.5) * 1.2, fr = Math.PI * 0.85 / ra;
    const HW = 1.1, SW = 0.7, LIFT = 0.12, A0 = -ra * 0.9, A1 = ra * 0.9;
    const mid = (a) => amp * Math.sin(fr * a + ph);
    return {
      props: [['pebble', -ra * 0.5, 0], ['rock', ra * 0.45, 0]].map(([k, a]) => [k, a, mid(a) + (HW + SW + 0.9) * (a < 0 ? 1 : -1)]),
      line: (n) => { const out = []; for (let k = 0; k <= n; k++) { const a = A0 + (A1 - A0) * k / n; out.push([a, mid(a)]); } return out; },
      cell(a, b, o) {
        plain(o);
        if (a < A0 - 0.5 || a > A1 + 0.5) return;
        const bc = mid(a), sl = amp * fr * Math.cos(fr * a + ph);
        const d = Math.abs(b - bc) / Math.sqrt(1 + sl * sl);   // distance across the road
        if (d > HW + SW + 0.35) return;
        const end = sstep(A0 - 0.5, A0 + 0.6, a) * sstep(A1 + 0.5, A1 - 0.6, a);
        o.mode = 2; o.S = LIFT * sstep(HW + SW, HW + 0.05, d) * end; o.m = 0.1;
        if (d < HW) { o.z = Z.road; o.g = GRAVEL; o.u = SOIL; o.t = 0.22; } else { o.z = Z.shoulder; o.g = SOIL; o.u = SOIL; }
      },
    };
  },

  // a soil hill with a gravel path winding up it, the sand for it dug from a shallow pit beside it
  hill(ra, rb, rnd) {
    const side = rnd() < 0.5 ? 1 : -1;
    const R = clamp(Math.min(0.38 * Math.min(ra, rb), 0.32 * ra), 2.4, 3.6), Hm = clamp(0.28 * R, 0.7, 1.0);
    const hx = side * (ra - R - 0.6) * 0.92, hz = 0;
    const H = (r) => (r < R ? Hm * 0.5 * (1 + Math.cos(Math.PI * r / R)) : 0);
    const vol = Hm * Math.PI * R * R * (0.5 - 2 / (Math.PI * Math.PI));
    // the pit: an ellipse on the other side, about as much sand as the hill needs
    const pa = clamp(0.3 * ra, 1.8, 3.2), pb = clamp(Math.sqrt(vol / 0.33 / Math.PI) ** 2 / pa, 2, 0.8 * rb), PD = clamp(vol / (0.5 * Math.PI * pa * pb), 0.35, 0.8);
    const px = -side * (ra - pa - 0.4) * 0.9, pz = 0;
    const turns = 1.1, TH = TAU * turns, th0 = rnd() * TAU, dir = rnd() < 0.5 ? 1 : -1;
    const r0 = R * 0.92, r1 = R * 0.3, PW = 0.55;
    const props = [];
    for (let n = 0; n < 3; n++) { const t = th0 + dir * (n * 2.1 + 0.4); props.push([n === 1 ? 'boulder2' : 'rock', hx + Math.cos(t) * (R + 0.9), hz + Math.sin(t) * (R + 0.9)]); }
    return {
      props, hill: { x: hx, z: hz, R },
      spiral: (step) => {   // points up the path, from its foot
        const out = [];
        for (let t = 0; t <= TH; t += step / Math.max(1, r0 - (r0 - r1) * t / TH)) { const r = r0 - (r0 - r1) * t / TH, th = th0 + dir * t; out.push([hx + Math.cos(th) * r, hz + Math.sin(th) * r]); }
        return out;
      },
      cell(a, b, o) {
        plain(o);
        const qa = a - hx, qb = b - hz, r = Math.hypot(qa, qb);
        if (r < R + 0.4) {
          o.mode = 2; o.z = Z.hill;
          let S = H(r);
          if (r < R * 0.82) { o.g = SOIL; o.u = SOIL; o.m = 0.3; }
          const rel = ((dir * (Math.atan2(qb, qa) - th0)) % TAU + TAU) % TAU;
          let best = 1e9, rs = 0;
          for (let k = 0; k < 2; k++) {
            const t = rel + k * TAU;
            if (t > TH) break;
            const rr = r0 - (r0 - r1) * t / TH, dd = Math.abs(r - rr);
            if (dd < best) { best = dd; rs = rr; }
          }
          const f = sstep(PW + 0.3, PW, best);
          if (f > 0) S = mix(S, H(rs) + 0.02, f);
          if (f > 0.5) { o.z = Z.path; o.g = GRAVEL; o.u = SOIL; o.t = 0.18; o.m = 0.15; }
          o.S = S;
          return;
        }
        const q = Math.hypot((a - px) / pa, (b - pz) / pb);
        if (q < 1.1) { o.mode = 2; o.z = Z.borrow; o.S = -PD * Math.max(0, 1 - q * q) * sstep(1.1, 0.95, q); }
      },
    };
  },

  // a pond with a sandy bank, a stream dug down to it from a little spring, a soil meadow, rocks, sticks and trees
  nature(ra, rb, rnd) {
    const flip = rnd() < 0.5 ? 1 : -1;
    const Ps = [0.6 * ra * flip, -0.55 * rb], Pp = [-0.48 * ra * flip, 0.36 * rb];
    const rp = clamp(0.25 * Math.min(ra, rb), 1.5, 2.5);
    let Dx = Ps[0] - Pp[0], Dz = Ps[1] - Pp[1];
    const dl = Math.hypot(Dx, Dz); Dx /= dl; Dz /= dl;
    const Pe = [Pp[0] + Dx * rp * 0.5, Pp[1] + Dz * rp * 0.5];
    const L = Math.hypot(Pe[0] - Ps[0], Pe[1] - Ps[1]), ux = (Pe[0] - Ps[0]) / L, uz = (Pe[1] - Ps[1]) / L, nx = -uz, nz = ux;
    const A = Math.min(1.3, 0.1 * L), WL = -0.12, CW = 0.42;
    const NP = 48, path = new Float32Array(NP * 2);
    for (let q = 0; q < NP; q++) {
      const s = q / (NP - 1), off = A * Math.sin(TAU * 1.2 * s) * (1 - 0.6 * s) * Math.sin(Math.PI * Math.min(1, s * 3));
      path[q * 2] = Ps[0] + ux * L * s + nx * off; path[q * 2 + 1] = Ps[1] + uz * L * s + nz * off;
    }
    const near = (a, b) => {
      let bd = 1e9, bs = 0;
      for (let q = 0; q < NP; q++) { const d = (a - path[q * 2]) ** 2 + (b - path[q * 2 + 1]) ** 2; if (d < bd) { bd = d; bs = q; } }
      return [Math.sqrt(bd), bs / (NP - 1)];
    };
    const trees = [];
    for (let tries = 0; tries < 60 && trees.length < 5; tries++) {
      const t = rnd() * TAU, q = 0.6 + rnd() * 0.28, a = Math.cos(t) * ra * q, b = Math.sin(t) * rb * q;
      if (near(a, b)[0] < 1.8 || Math.hypot(a - Pp[0], b - Pp[1]) < rp + 1.8 || Math.hypot(a - Ps[0], b - Ps[1]) < 1.6) continue;
      if (trees.some(([, x, z]) => Math.hypot(x - a, z - b) < 2.2)) continue;
      trees.push([trees.length < 2 ? 'tree' : 'bush', a, b, 0.75 + rnd() * 0.3]);
    }
    const along = (s, side) => { const q = Math.round(s * (NP - 1)); return [path[q * 2] + nx * side, path[q * 2 + 1] + nz * side]; };
    const props = [['rock', ...along(0.3, 1.1)], ['stick', ...along(0.6, -1.4)], ['log', Pp[0] - Dx * 0.2 + nx * (rp + 1.1), Pp[1] - Dz * 0.2 + nz * (rp + 1.1)]];
    return {
      props, trees,
      spring: { a: Ps[0], b: Ps[1], rate: 2.4, secs: 50 },
      cell(a, b, o) {
        plain(o);
        const qp = Math.hypot(a - Pp[0], b - Pp[1]) / rp;
        if (qp < 1.5) {
          o.mode = 1; o.f = sstep(1.5, 1.25, qp); o.z = qp < 1 ? Z.pond : Z.lip;
          o.S = 0.12 * bump((qp - 1.15) / 0.3);
          if (qp < 1) { const t = 1 - qp * qp; o.S = Math.min(o.S, -0.58 * t * (0.7 + 0.3 * t)); }
          if (qp < 0.95) { o.g = CLAY; o.u = SOIL; o.t = 0.15; o.m = 1; } else { o.g = SAND; o.u = SOIL; o.t = 0.12; o.m = 0.35; }
          if (qp < 1.02 && o.S < WL) o.W = WL;
          return;
        }
        const qs = Math.hypot(a - Ps[0], b - Ps[1]) / 0.7;
        if (qs < 1.2) { o.mode = 2; o.z = Z.spring; o.S = -0.3 * bump(qs / 1.2); o.g = CLAY; o.u = SOIL; o.t = 0.12; o.m = 1; return; }
        const [d, s] = near(a, b);
        if (d < CW + 0.45) {
          o.mode = 2; o.z = Z.stream;
          o.S = -(0.26 + 0.12 * s) * Math.max(0, 1 - (d / (CW + 0.45)) ** 2);
          o.g = d < CW + 0.1 ? CLAY : SOIL; o.u = SOIL; o.t = 0.12; o.m = 0.8;
          return;
        }
        // the meadow: soil, laid where the grader passes (its height stays as it is)
        if (Math.hypot(a / ra, b / rb) < 0.78 && d > CW + 1.2 && qp > 1.9 && qs > 2) { o.z = Z.meadow; o.g = SOIL; o.u = SOIL; o.m = 0.3; }
      },
    };
  },

  // a damp sand castle (a keep and four towers) inside a round moat of water
  castle(ra, rb, rnd) {
    const K = clamp(0.17 * Math.min(ra, rb), 1.1, 1.5), HK = 0.5, TR = 0.52, HT = HK + 0.28;
    const MI = K * Math.SQRT2 + TR + 0.65, MO = MI + 1.0, WL = -0.1;
    const corner = (a, b) => Math.min(Math.hypot(Math.abs(a) - K, Math.abs(b) - K), 9);
    return {
      props: [['pebble', -MO - 0.9, MO * 0.4], ['stick', MO * 0.6, MO + 0.9]],
      towers: [[K, K], [-K, K], [K, -K], [-K, -K]],
      cell(a, b, o) {
        plain(o);
        const ax = Math.abs(a), bz = Math.abs(b), e = Math.max(ax, bz), e4 = Math.hypot(a, b);
        if (e4 > MO + 1.0) return;
        o.mode = 1; o.f = sstep(MO + 1.0, MO + 0.5, e4); o.g = SAND; o.u = SAND; o.m = 0.6;
        let S = 0;
        if (e < K + 0.45) { o.z = Z.keep; S = HK * sstep(K + 0.45, K, e); if (e < K && e > K - 0.32) S += 0.16 * (Math.sin((ax > bz ? b : a) * Math.PI / 0.5) > 0 ? 1 : 0); else if (e <= K - 0.32) S = HK - 0.1; }
        const tc = corner(a, b);
        if (tc < TR + 0.4) { o.z = Z.tower; S = Math.max(S, tc < TR - 0.25 ? HT - 0.08 : HT * sstep(TR + 0.4, TR, tc)); }
        if (e4 > MI - 0.4 && e4 < MO + 0.5) { o.z = Z.moat; S = Math.min(S, -0.42 * bump((e4 - (MI + MO) / 2) / ((MO - MI) / 2 + 0.4))); }
        if (S < WL && e4 > MI - 0.6 && e4 < MO + 0.6) { o.W = WL; o.m = 1; }
        o.S = S;
      },
    };
  },

  // a quarry: a pit stepped down in terraces, a ramp to the bottom, clay and a puddle at the bottom, the dug stone heaped
  quarry(ra, rb, rnd) {
    const pa = ra * 0.42, pb = rb * 0.4, side = rnd() < 0.5 ? 1 : -1, STEP = 0.24;
    const hx = -side * ra * 0.74, hz = -rb * 0.56, hr = clamp(0.22 * Math.min(ra, rb), 1.4, 2.2);
    return {
      props: [['boulder', -side * pa * 0.25, pb * 0.15], ['rock2', side * pa * 0.1, -pb * 0.3], ['rock', -side * pa * 0.55, pb * 0.55]],
      cell(a, b, o) {
        plain(o);
        const qh = Math.hypot(a - hx, b - hz) / hr;
        if (qh < 1) { o.mode = 2; o.z = Z.heap; o.S = 1.0 * (1 - qh * qh) ** 1.3; o.g = GRAVEL; o.u = GRAVEL; o.m = 0.1; return; }
        const q = Math.hypot(a / pa, b / pb);
        const rx = side * a, rz = b - pb * 0.05;
        const onRamp = Math.abs(rz) < 0.95 && rx > pa * 0.2 && rx < pa * 1.12;
        if (q > 1.15 && !onRamp) return;
        o.mode = 1; o.f = onRamp ? 1 : sstep(1.15, 1.0, q); o.z = Z.pit; o.g = SOIL; o.u = SAND; o.t = 0.3; o.m = 0.2;
        let S = 0;
        if (q < 1) {
          const x = (1 - q) * 4, level = Math.min(3, Math.floor(x));
          S = -STEP * (level + (level < 3 ? sstep(0.5, 1, x - level) : 0));
          o.g = level >= 2 ? CLAY : GRAVEL; o.u = CLAY; o.t = 0.15; o.m = level >= 3 ? 0.6 : 0.25;
          if (level >= 3) o.u = CLAY;
        }
        if (onRamp) {
          const R = -STEP * 3 * sstep(pa * 1.12, pa * 0.25, rx), f = sstep(0.95, 0.7, Math.abs(rz));
          S = mix(S, R, f);
          if (f > 0.5) { o.z = Z.ramp; o.g = GRAVEL; o.u = CLAY; o.t = 0.18; }
        }
        if (q < 0.25 && S < -STEP * 3 + 0.1) o.W = -STEP * 3 + 0.08;
        o.S = S;
      },
    };
  },
};

// ------------------------------------------------------------------ what each scene asks of the fleet
// One part per job, started once the parts it waits for (after) are done or skipped. Kinds:
//   dig    diggers work the too-high cells of the zones (workArea), round after round; spoil: where a dump truck that
//          helps carries the sand (the too-low cells of those zones, as dump spots)
//   spoil  "pile here" on the ghost: filled by the dig part it belongs to (of)
//   fill   a loader or skid steer scoops sand from outside the scene and tips it on the too-low cells
//   bring  a dump truck brings loads to the too-low cells (it calls a free digger to fill it)
//   push   a bulldozer: 'ring' passes round a lake's rim, 'inward' pushes up a hill, or 'area' passes
//   grade  a grader: 'area' passes or the 'spiral' path up a hill;  roll: the roller's passes
//          (paint: these lay the scene's kind of ground where they pass: 'top' its own, 'under' what lies under it)
//   water  the water truck sprays it full;  pour: the cement mixer pours wet sand;  props: the flatbed brings rocks and
//          the crane sets them down;  spring: water wells up;  trees: trees and bushes grow
// kinds: zones whose kind of ground (and wetness) is laid when the part is done. budget: seconds before it gives up.
export const RECIPES = {
  lake: [
    { id: 'dig', kind: 'dig', zones: ['lake', 'rim'], sel: 'cut', machines: ['excavator', 'backhoe'], n: 2, spoil: 'pile', kinds: ['lake'], budget: 180 },
    { id: 'pile', kind: 'spoil', of: 'dig', zones: ['rim', 'heap'], sel: 'fill' },
    { id: 'rim', kind: 'push', how: 'ring', zones: ['rim'], machines: ['bulldozer'], after: ['dig'], paint: 'top', kinds: ['rim'], budget: 90 },
    { id: 'water', kind: 'water', zones: ['lake'], machines: ['watertruck'], after: ['dig'], budget: 90 },
    { id: 'rocks', kind: 'props', after: ['dig'], budget: 110 },
  ],
  // the grader levels the band (soil), loaders and the dump truck fill the low spots, the roller packs it (gravel)
  road: [
    { id: 'grade', kind: 'grade', how: 'area', zones: ['road', 'shoulder'], machines: ['grader'], paint: 'under', kinds: ['shoulder'], budget: 120 },
    { id: 'fill', kind: 'fill', zones: ['road', 'shoulder'], sel: 'fill', machines: ['loader', 'skidsteer'], n: 2, budget: 100 },
    { id: 'bring', kind: 'bring', zones: ['road'], sel: 'fill', machines: ['dumptruck'], budget: 100 },
    // the water truck damps the new fill first, as real crews do, so the roller packs it hard (skipped without one)
    { id: 'wet', kind: 'wet', zones: ['road'], machines: ['watertruck'], after: ['fill', 'bring'], budget: 45 },
    { id: 'roll', kind: 'roll', zones: ['road'], machines: ['roller'], after: ['fill', 'bring', 'wet'], paint: 'top', kinds: ['road'], budget: 110 },
    { id: 'rocks', kind: 'props', after: ['fill'], budget: 120 },
  ],
  hill: [
    { id: 'dig', kind: 'dig', zones: ['borrow'], sel: 'cut', machines: ['excavator', 'backhoe'], n: 2, spoil: 'pile', budget: 160 },
    { id: 'pile', kind: 'spoil', of: 'dig', zones: ['hill', 'path'], sel: 'fill' },
    { id: 'fill', kind: 'fill', zones: ['hill', 'path'], sel: 'fill', machines: ['loader', 'skidsteer'], n: 2, budget: 150 },
    { id: 'push', kind: 'push', how: 'inward', zones: ['hill'], machines: ['bulldozer'], after: ['dig'], paint: 'top', kinds: ['hill'], budget: 80 },
    { id: 'path', kind: 'grade', how: 'spiral', zones: ['path'], machines: ['grader'], after: ['push'], paint: 'top', kinds: ['path'], budget: 70 },
    { id: 'rocks', kind: 'props', after: ['push'], budget: 110 },
  ],
  nature: [
    { id: 'pond', kind: 'dig', zones: ['pond', 'lip'], sel: 'cut', machines: ['excavator', 'backhoe'], n: 1, spoil: 'bank', kinds: ['pond', 'lip'], budget: 150 },
    { id: 'bank', kind: 'spoil', of: 'pond', zones: ['lip'], sel: 'fill' },
    { id: 'stream', kind: 'dig', zones: ['stream', 'spring'], sel: 'cut', machines: ['backhoe', 'excavator', 'skidsteer'], n: 1, kinds: ['stream', 'spring'], budget: 150 },
    { id: 'meadow', kind: 'grade', how: 'area', zones: ['meadow'], machines: ['grader'], paint: 'top', kinds: ['meadow'], budget: 120 },
    { id: 'water', kind: 'water', zones: ['pond'], machines: ['watertruck'], after: ['pond'], budget: 90 },
    { id: 'spring', kind: 'spring', after: ['stream', 'pond'] },
    { id: 'rocks', kind: 'props', after: ['stream'], budget: 110 },
    { id: 'trees', kind: 'trees', after: ['meadow'] },
  ],
  // like a real sand castle: the moat is dug and its sand heaped in the middle, loaders top up the keep and towers,
  // the mixer pours the towers, then the moat is filled
  castle: [
    { id: 'moat', kind: 'dig', zones: ['moat'], sel: 'cut', machines: ['excavator', 'backhoe'], n: 2, spoil: 'heap', kinds: ['moat'], budget: 120 },
    { id: 'heap', kind: 'spoil', of: 'moat', zones: ['keep', 'tower'], sel: 'fill', kinds: ['keep'] },
    { id: 'fill', kind: 'fill', zones: ['keep', 'tower'], sel: 'fill', machines: ['loader', 'skidsteer'], n: 1, after: ['moat'], kinds: ['keep', 'tower'], budget: 70 },
    { id: 'towers', kind: 'pour', zones: ['tower'], machines: ['mixer'], after: ['moat'], budget: 70 },
    { id: 'water', kind: 'water', zones: ['moat'], machines: ['watertruck'], after: ['fill', 'towers'], budget: 80 },
    { id: 'rocks', kind: 'props', after: ['moat'], budget: 100 },
  ],
  quarry: [
    { id: 'dig', kind: 'dig', zones: ['pit', 'ramp'], sel: 'cut', machines: ['excavator', 'backhoe'], n: 2, spoil: 'heap', kinds: ['pit'], budget: 190 },
    { id: 'heap', kind: 'spoil', of: 'dig', zones: ['heap'], sel: 'fill', kinds: ['heap'] },
    { id: 'ramp', kind: 'grade', how: 'area', zones: ['ramp'], machines: ['grader'], after: ['dig'], paint: 'top', kinds: ['ramp'], budget: 80 },
    { id: 'water', kind: 'water', zones: ['pit'], machines: ['watertruck'], after: ['dig'], budget: 70 },
    { id: 'rocks', kind: 'props', after: ['dig'], budget: 110 },
  ],
};

// the ghost's colours for each kind of part (soft, see-through)
export const COLORS = {
  dig: 0xff8a3d, spoil: 0xffd23f, fill: 0xffd23f, bring: 0xffd23f, push: 0xe9b36a, grade: 0xb7bdc4, roll: 0x6f7a85,
  water: 0x3fa7f0, pour: 0xf2a3c0, props: 0xffffff, trees: 0x3f9a3a, spring: 0x3fa7f0, wet: 0x7cc3ee,
};
const MEADOW = 0x8fd46a;

// ------------------------------------------------------------------ the plan
export function makePlan(sand, id, area, rnd) {
  const make = SCENES[id];
  if (!make || !area) return null;
  const n = sand.n, dx = sand.dx, half = sand.size / 2;
  // a little smaller than the screen and never huge, so a fleet of toys can build it in a few minutes
  const ra = clamp(area.ra * 0.86, 4.5, 10), rb = clamp(area.rb * 0.8, 4.5, 9.5);
  const ext = 1 + MARGIN / Math.min(ra, rb);
  // area.rot: quarter turns (clockwise on screen) of the scene's own axes from screen right (a) and screen down (b)
  const rot = ((area.rot | 0) % 4 + 4) % 4, cs = [1, 0, -1, 0][rot], sn = [0, 1, 0, -1][rot];
  const ax = cs * AX + sn * BX, az = cs * AZ + sn * BZ, bx = -sn * AX + cs * BX, bz = -sn * AZ + cs * BZ;
  const ex = Math.hypot(ra * ax, rb * bx) * ext, ez = Math.hypot(ra * az, rb * bz) * ext;
  const cx = clamp(area.x, -half + ex + 0.6, half - ex - 0.6) || 0, cz = clamp(area.z, -half + ez + 0.6, half - ez - 0.6) || 0;
  const sc = make(ra, rb, rnd);
  const [ci0, cj0] = sand.toCell(cx - ex, cz - ez), [ci1, cj1] = sand.toCell(cx + ex, cz + ez);
  const i0 = Math.max(0, Math.floor(ci0)), i1 = Math.min(n - 1, Math.ceil(ci1)), j0 = Math.max(0, Math.floor(cj0)), j1 = Math.min(n - 1, Math.ceil(cj1));
  // the work-area grid (region.js): CELL units, each one 4 x 4 sand cells
  const RG = new Region(sand.size), RN = RG.n, per = Math.round(CELL / dx);
  const ri0 = Math.floor(i0 / per), ri1 = Math.floor(i1 / per), rj0 = Math.floor(j0 / per), rj1 = Math.floor(j1 / per);
  const RW = ri1 - ri0 + 1, RH = rj1 - rj0 + 1;
  // the sand now, averaged over each work-area cell, and smoothed (the ground a road or hill follows)
  const avg = new Float32Array(RW * RH);
  for (let rj = 0; rj < RH; rj++) for (let ri = 0; ri < RW; ri++) {
    let s = 0;
    for (let j = (rj0 + rj) * per; j < (rj0 + rj + 1) * per; j++) for (let i = (ri0 + ri) * per; i < (ri0 + ri + 1) * per; i++) s += sand.h[j * n + i];
    avg[rj * RW + ri] = s / (per * per);
  }
  let ref = avg;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(RW * RH), R = 3;
    for (let rj = 0; rj < RH; rj++) for (let ri = 0; ri < RW; ri++) {
      let s = 0, c = 0;
      for (let b = Math.max(0, rj - R); b <= Math.min(RH - 1, rj + R); b++) for (let a = Math.max(0, ri - R); a <= Math.min(RW - 1, ri + R); a++) { s += ref[b * RW + a]; c++; }
      out[rj * RW + ri] = s / c;
    }
    ref = out;
  }
  const refAt = (i, j) => ref[(Math.floor(j / per) - rj0) * RW + (Math.floor(i / per) - ri0)];
  // every sand cell the scene shapes
  const cap = (i1 - i0 + 1) * (j1 - j0 + 1), o = {};
  const P = {
    id, sc, cx, cz, ra, rb, ext, ex, ez, rot, sand, RN, per,
    idx: new Int32Array(cap), rc: new Int32Array(cap), h0: new Float32Array(cap), hT: new Float32Array(cap), S: new Float32Array(cap),
    f: new Float32Array(cap), mode: new Uint8Array(cap), z: new Uint8Array(cap), g: new Int8Array(cap), u: new Uint8Array(cap), t: new Float32Array(cap),
    m: new Float32Array(cap), W: new Float32Array(cap), N: 0, base: 0,
  };
  let bs = 0, bn = 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = (i + 0.5) * dx - half, z = (j + 0.5) * dx - half;
    const ox = x - cx, oz = z - cz, a = ox * ax + oz * az, b = ox * bx + oz * bz;
    if (Math.hypot(a / ra, b / rb) >= ext) continue;
    sc.cell(a, b, o);
    if (!o.mode && !o.z && o.g < 0) continue;
    const k = j * n + i, c = P.N++;
    P.idx[c] = k; P.rc[c] = Math.floor(j / per) * RN + Math.floor(i / per);
    P.h0[c] = sand.h[k]; P.S[c] = o.S; P.f[c] = o.f; P.mode[c] = o.mode; P.z[c] = o.z;
    P.g[c] = o.g; P.u[c] = o.u >= 0 ? o.u : Math.max(0, o.g); P.t[c] = o.t; P.m[c] = o.m; P.W[c] = o.W;
    if (o.mode === 1) { bs += sand.h[k] * o.f; bn += o.f; }
    if (o.mode === 2) P.hT[c] = refAt(i, j);   // the smoothed ground under it, for now
  }
  P.base = bn > 0 ? bs / bn : 0;
  for (let c = 0; c < P.N; c++) {
    const md = P.mode[c];
    if (md === 1) { P.hT[c] = Math.max(0.05, mix(P.h0[c], P.base + P.S[c], P.f[c])); if (P.W[c] > -1e9) P.W[c] += P.base; }
    else if (md === 2) { const r = P.hT[c]; P.hT[c] = Math.max(0.05, r + P.S[c]); if (P.W[c] > -1e9) P.W[c] += r; }
    else P.hT[c] = P.h0[c];
    if (P.W[c] > -1e9 && P.W[c] < P.hT[c] + 0.02) P.W[c] = -Infinity;
  }
  // the work-area cells: their mean target, zone (the most common), and water level
  const RC = new Map();   // region cell -> { c, n, h0, hT, zc: counts, wn, w }
  for (let c = 0; c < P.N; c++) {
    const r = P.rc[c];
    let e = RC.get(r);
    if (!e) { e = { c: r, n: 0, h0: 0, hT: 0, zc: new Map(), wn: 0, w: 0, f: 0 }; RC.set(r, e); }
    e.n++; e.h0 += P.h0[c]; e.hT += P.hT[c]; e.f += P.f[c];
    if (P.z[c]) e.zc.set(P.z[c], (e.zc.get(P.z[c]) || 0) + 1);
    if (P.W[c] > -1e9) { e.wn++; e.w += P.W[c]; }
  }
  const T = P.T = new Float32Array(RN * RN).fill(NaN);     // target mean height of each work-area cell
  const ZN = P.ZN = new Uint8Array(RN * RN);                 // its zone
  const WT = P.WT = new Float32Array(RN * RN).fill(NaN);    // its water level (NaN: no water)
  P.list = [];
  for (const e of RC.values()) {
    if (e.n < per * per * 0.5) continue;   // mostly outside the scene
    let zb = 0, zn = 0;
    for (const [zz, cnt] of e.zc) if (cnt > zn) { zn = cnt; zb = zz; }
    if (!zb) continue;
    T[e.c] = e.hT / e.n; ZN[e.c] = zb;
    if (e.wn > e.n * 0.5) WT[e.c] = e.w / e.wn;
    P.list.push(e.c);
  }
  P.toWorld = (a, b) => [cx + a * ax + b * bx, cz + a * az + b * bz];
  P.cells = (zones, sel = 'all') => {
    const zs = zones.map((k) => Z[k]), out = [];
    for (const c of P.list) {
      if (!zs.includes(ZN[c])) continue;
      const d = T[c] - P.curAt(c);
      if (sel === 'cut' && !(d < -TOL)) continue;
      if (sel === 'fill' && !(d > TOL)) continue;
      if (sel === 'water' && !(WT[c] === WT[c])) continue;
      out.push(c);
    }
    return out;
  };
  // the sand (or sand and water) height of a work-area cell now: the mean of its sand cells
  P.curAt = (c, water = false) => {
    const i0c = (c % RN) * per, j0c = ((c / RN) | 0) * per, h = sand.h, w = sand.w;
    let s = 0;
    for (let j = j0c; j < j0c + per; j++) for (let i = i0c; i < i0c + per; i++) { const k = j * n + i; s += h[k]; if (water) s += w[k]; }
    return s / (per * per);
  };
  P.surfAt = (c) => P.curAt(c, true);
  // how far the scene is from its plan: mean |now - target| over its cells (for tests)
  P.error = () => { let s = 0; for (const c of P.list) s += Math.abs(P.curAt(c) - T[c]); return P.list.length ? s / P.list.length : 0; };
  return P;
}

// ------------------------------------------------------------------ the ghost
// A soft see-through overlay draped on the sand: one vertex per work-area cell, tinted by the first part still to do
// there (dig, then water, say), brighter round the edges of each part, and faint diagonal stripes like a plan. Its
// colours ease when a part (or a cell of it) is done; its heights follow the sand a few rows each frame.
let STRIPES = null;
function stripes() {
  if (STRIPES) return STRIPES;
  const S = 32, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = ((x + y) % 16) < 8 ? 255 : 170, k = (y * S + x) * 4;
    d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
  }
  STRIPES = new THREE.DataTexture(d, S, S);
  STRIPES.wrapS = STRIPES.wrapT = THREE.RepeatWrapping;
  STRIPES.magFilter = THREE.LinearFilter; STRIPES.needsUpdate = true;
  return STRIPES;
}

export class Ghost {
  // parts: the job's parts in order, each { kind, def, pos (Int32Array over the grid: index + 1 of a cell in the part),
  //   done (Uint8Array per cell of the part), state ('wait' | 'run' | 'done' | 'skip') }
  constructor(plan, parts, { fadeIn = true } = {}) {
    this.plan = plan; this.parts = parts;
    const RN = plan.RN;
    let i0 = RN, i1 = -1, j0 = RN, j1 = -1;
    const mark = new Uint8Array(RN * RN);
    const add = (c) => { mark[c] = 1; const i = c % RN, j = (c / RN) | 0; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; };
    for (const p of parts) if (p.cells) for (const c of p.cells) add(c);
    this.empty = i1 < 0;
    if (this.empty) { this.mesh = new THREE.Group(); return; }
    i0 = Math.max(0, i0 - 1); j0 = Math.max(0, j0 - 1); i1 = Math.min(RN - 1, i1 + 1); j1 = Math.min(RN - 1, j1 + 1);
    const W = i1 - i0 + 1, H = j1 - j0 + 1, NV = W * H;
    Object.assign(this, { i0, j0, W, H, NV });
    this.bbox = { x0: i0 * CELL - plan.sand.size / 2, x1: (i1 + 1) * CELL - plan.sand.size / 2, z0: j0 * CELL - plan.sand.size / 2, z1: (j1 + 1) * CELL - plan.sand.size / 2 };
    const pos = new Float32Array(NV * 3), uv = new Float32Array(NV * 2);
    this.col = new Float32Array(NV * 4);       // shown colour and alpha
    this.want = new Float32Array(NV * 4);      // the colour and alpha it eases toward
    this.cell = new Int32Array(NV);
    const half = plan.sand.size / 2;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const v = j * W + i, x = (i0 + i + 0.5) * CELL - half, z = (j0 + j + 0.5) * CELL - half;
      pos[v * 3] = x; pos[v * 3 + 2] = z; pos[v * 3 + 1] = plan.sand.surfaceAt(x, z) + 0.06;
      uv[v * 2] = (x + z) * 0.25; uv[v * 2 + 1] = (z - x) * 0.25;
      this.cell[v] = (j0 + j) * RN + (i0 + i);
    }
    const idx = [];
    for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      if (mark[this.cell[a]] || mark[this.cell[b]] || mark[this.cell[c]] || mark[this.cell[d]]) idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, alphaMap: stripes(),
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, fog: false });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 3; this.mesh.frustumCulled = false; this.mesh.name = 'build-ghost';
    this.row = 0; this.easing = true; this.fade = 1; this.fading = false;
    this.tmp = new THREE.Color();
    this.refresh();
    this.col.set(this.want);
    if (fadeIn) for (let v = 0; v < NV; v++) this.col[v * 4 + 3] = 0;   // it fades in (not when it is only laid again)
  }
  // slide the whole overlay by (ox, oz) on the ground (the plan being dragged), its heights at once on the sand there
  shift(ox, oz, sand) {
    if (this.empty) return;
    this.mesh.position.set(ox, 0, oz);
    const pos = this.mesh.geometry.attributes.position, a = pos.array;
    for (let v = 0; v < this.NV; v++) a[v * 3 + 1] = sand.surfaceAt(a[v * 3] + ox, a[v * 3 + 2] + oz) + 0.06;
    pos.needsUpdate = true;
  }

  // the part shown at a work-area cell: the first one that still has work to do there
  shownAt(c) {
    for (let k = 0; k < this.parts.length; k++) {
      const p = this.parts[k];
      if (!p.pos) continue;
      const q = p.pos[c];
      if (!q) continue;
      if (p.state === 'done' || p.state === 'skip') continue;
      if (p.done[q - 1]) continue;
      return k;
    }
    return -1;
  }
  // work out what every vertex should look like now (after the parts or their cells changed)
  refresh() {
    if (this.empty) return;
    const { W, H, want, cell } = this, show = this.show || (this.show = new Int16Array(this.NV));
    for (let v = 0; v < this.NV; v++) show[v] = this.shownAt(cell[v]);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const v = j * W + i, k = show[v];
      if (k < 0) { want[v * 4 + 3] = 0; continue; }
      const p = this.parts[k];
      // an edge: a neighbour shows another part (or nothing)
      const edge = (i > 0 && show[v - 1] !== k) || (i < W - 1 && show[v + 1] !== k) || (j > 0 && show[v - W] !== k) || (j < H - 1 && show[v + W] !== k);
      const hex = p.def.zones && p.def.zones[0] === 'meadow' ? MEADOW : (COLORS[p.kind] ?? 0xffffff);
      this.tmp.setHex(hex);
      want[v * 4] = this.tmp.r; want[v * 4 + 1] = this.tmp.g; want[v * 4 + 2] = this.tmp.b;
      want[v * 4 + 3] = (p.kind === 'props' || p.kind === 'trees' ? 0.6 : 0.42) + (edge ? 0.32 : 0) + (p.state === 'run' ? 0.06 : 0);
    }
    this.easing = true;
  }
  fadeOut() { this.fading = true; this.easing = true; }

  // ease the colours, follow the sand a few rows at a time; true while anything changes
  update(dt, sand) {
    if (this.empty) return false;
    let busy = false;
    if (this.fading) { this.fade = Math.max(0, this.fade - dt / 1.2); busy = true; }
    if (this.easing) {
      const col = this.col, want = this.want, k = Math.min(1, dt * 2.2), fa = this.fade;
      let still = false;
      for (let q = 0; q < this.NV * 4; q++) {
        const w = (q & 3) === 3 ? want[q] * fa : want[q];
        const d = w - col[q];
        if (d > 0.003 || d < -0.003) { col[q] += d * k; still = true; } else col[q] = w;
      }
      this.easing = still || this.fading;
      this.mesh.geometry.attributes.color.needsUpdate = true;
      busy = true;
    }
    // heights: a slice of rows each frame while the sand moves (machines at work), so it never floats or sinks
    if (sand.busy() || this.row < this.H) {
      const pos = this.mesh.geometry.attributes.position, a = pos.array, W = this.W, rows = Math.max(1, Math.ceil(this.H / 12));
      const ox = this.mesh.position.x, oz = this.mesh.position.z;
      for (let r = 0; r < rows; r++) {
        const j = this.row % this.H;
        for (let i = 0; i < W; i++) { const v = j * W + i; a[v * 3 + 1] = sand.surfaceAt(a[v * 3] + ox, a[v * 3 + 2] + oz) + 0.06; }
        this.row++;
      }
      if (this.row > this.H * 1000) this.row = this.H;
      pos.needsUpdate = true;
      busy = true;
    }
    return busy;
  }
  get gone() { return this.empty || (this.fading && this.fade <= 0); }
  dispose() { if (this.mesh.geometry) this.mesh.geometry.dispose(); if (this.mat) this.mat.dispose(); }
}
