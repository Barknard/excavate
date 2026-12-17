import * as THREE from 'three';
import * as FD from '../fleetdetail.js';
import { Machine } from './machine.js';
import { laneStep, sweepLanes } from '../lanework.js';
import { ownDiceFor } from './strain.js';
import { BK, CB, CH, DK, LR, ST, TAU, Y, YD, axle, box, clamp, cyl, lamp, lampMarker, tailLamps, marker, mats, pin, rails, rbox, stack, torus, wrapAngle, HEFT } from './kit.js';

// ======================================================================================================================
//                                                    Road roller
// ======================================================================================================================
// row 103: the drum's vibration: how far it buzzes (m) and how fast it looks (a second; real drums run 30 to 50 a
// second, too fast to see), how much the front frame trembles (radians), how long it takes to wind up or down and to
// stop after the drum stops pressing (s), and how often dry ground beside the drum shivers up dust (s)
export const VIB = { amp: 0.006, hz: 11, tremble: 0.004, wind: 0.6, hold: 0.3, dust: 0.5 };
const ROLLER = {
  kind: 'roller', label: 'Road Roller', action: 'roll', steer: 'wheel', speed: 1.3, turnR: 2.4,
  radius: 2.1, halfSize: { x: 1.1, y: 2.35, z: 1.65 }, boxOffset: { x: 0, y: 0, z: -0.08 },
  discs: [[0.9, 1.08], [-0.85, 1.05]], foot: { l: 0.95, w: 0.9 },
  voice: { pitch: 1.1, gain: 0.4, kind: 'diesel' },
  prints: { pitch: 0.18, at: [[0.72, -0.95], [-0.72, -0.95]], w: 0.4, l: 0.05, a: 0.1 },
  press: [[0.72, -0.95, 0.35, 0.2, 0.08], [-0.72, -0.95, 0.35, 0.2, 0.08]],
  dust: [[0.72, -1.3], [-0.72, -1.3]],
  hits: [[0, 1.0, -0.8], [0, 1.6, -0.3], [0, 0.6, 0.95]],
};
export class RoadRoller extends Machine {
  static SPEC = ROLLER;
  constructor(o) { super(o, ROLLER); this.rollAcc = 0; this.vib = 0; this.vibOn = 0; this.vibPh = 0; this.vibDust = 0; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    b.add(box(0.4, 0.35, 0.3), DK, 0, 0.75, 0.1);                                   // hinge
    b.add(rbox(1.2, 0.45, 1.5, 0.06), Y, 0, 0.82, -0.85);
    b.add(rbox(1.15, 0.52, 1.0, 0.08), Y, 0, 1.28, -1.2);
    b.add(box(1.05, 0.04, 0.95), YD, 0, 1.55, -1.2);
    b.addT(box(0.8, 0.34, 0.02), m.grille, 0, 1.26, -1.71);
    b.addT(box(1.1, 0.12, 0.02), m.hazard, 0, 0.84, -1.61);
    for (const sx of [-1, 1]) {
      b.addT(box(0.02, 0.24, 0.6), m.grille, sx * 0.585, 1.3, -1.2);
      b.add(box(0.12, 0.08, 0.03), LR, sx * 0.45, 1.05, -1.61, 0, 0, 0, false);
      b.add(box(0.5, 0.05, 0.8), Y, sx * 0.72, 1.07, -0.95);                       // fenders
    }
    tailLamps(b, root, 0.45, 1.05, -1.625, 0.12, 0.08, 'in');                       // brake and reverse lights (lights.js)
    // operator platform under a canopy
    b.add(box(1.1, 0.06, 0.7), DK, 0, 1.06, -0.25);
    b.add(rbox(0.36, 0.4, 0.12, 0.04), BK, 0, 1.42, -0.5);
    b.add(rbox(0.36, 0.08, 0.32, 0.03), BK, 0, 1.22, -0.36);
    b.add(cyl(0.03, 0.42, 8), DK, 0, 1.28, 0.02, -0.4, 0, 0);
    b.add(torus(0.13, 0.016, 14, 5), BK, 0, 1.48, 0.07, -1.0, 0, 0, false);
    for (const [px, pz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.add(box(0.07, 0.98, 0.07), DK, px * 0.56, 1.56, -0.27 + pz * 0.36);
    b.add(rbox(1.3, 0.08, 0.98, 0.03), Y, 0, 2.08, -0.27);
    for (const sx of [-1, 1]) rails(b, [[sx * 0.56, 1.1, 0.1], [sx * 0.62, 1.35, 0.15], [sx * 0.62, 1.35, -0.62]], 0.018, DK);
    const ex = stack(b, 0.4, 1.55, -1.45, 0.45);
    const l0 = lamp(b, 0.42, 2.02, 0.12), l1 = lamp(b, -0.42, 2.02, 0.12);
    FD.rollerBody(b);
    b.build(root);
    marker(root, 'beaconAt', 0.3, 2.12, -0.5);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);
    axle(root, 'wR', [0.72, -0.72], 0.5, 0.42, -0.95, Y, { lugs: 0 });
    // front frame with the steel drum in its yoke
    const front = new THREE.Group(); front.name = 'front';
    front.position.set(0, 0, 0.15);
    front.userData.contact = { r: 0.55, xs: [0.95, -0.95], hub: [0, 0.55, 0.65] };   // the drum's yoke rocks over ridges
    const f = new CB();
    for (const sx of [-1, 1]) {
      f.add(box(0.08, 0.72, 0.95), Y, sx * 1.04, 0.72, 0.8);
      f.add(box(0.1, 0.12, 0.12), DK, sx * 1.04, 0.55, 0.8);
    }
    f.add(rbox(2.2, 0.18, 0.55, 0.05), Y, 0, 1.16, 0.75);
    f.addT(box(2.0, 0.12, 0.02), m.hazard, 0, 1.16, 1.03);
    f.add(box(1.95, 0.05, 0.06), DK, 0, 0.38, 1.38);                                 // scraper bar
    f.add(pin(0.025, 1.9), ST, 0, 1.05, 1.06, 0, 0, 0, false);                       // spray bar
    f.add(box(0.4, 0.3, 0.3), DK, 0, 0.75, 0.0);
    FD.rollerFront(f);
    f.build(front);
    const drum = new THREE.Group(); drum.name = 'drum';
    drum.position.set(0, 0.55, 0.8);
    const dm = new CB();
    dm.add(cyl(0.55, 1.9, 30).rotateZ(Math.PI / 2), ST);
    for (const sx of [-1, 1]) {
      dm.add(cyl(0.56, 0.05, 30).rotateZ(Math.PI / 2), DK, sx * 0.93, 0, 0);
      dm.add(cyl(0.2, 0.07, 14).rotateZ(Math.PI / 2), Y, sx * 0.97, 0, 0);
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; dm.add(cyl(0.04, 0.06, 6).rotateZ(Math.PI / 2), CH, sx * 0.98, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0, 0, 0, false); }
    }
    FD.rollerDrum(dm);
    dm.build(drum);
    front.add(drum);
    root.add(front);
    return root;
  }

  // row 104: what its tool reaches and holds, for the router and job planner (machines/profile.js)
  workProfile() {
    return { drumWidth: 1.9 };   // (the drum's yoke, userData.contact xs: 0.95 each side)
  }
  rig() { this.front = this.part('front'); this.drum = this.part('drum'); this.wR = this.part('wR'); }

  plan(o) {
    const pos = this.root.position;
    let ux = o.x - pos.x, uz = o.z - pos.z;
    const d = Math.hypot(ux, uz);
    const steps = [];
    if (o.to) {
      // a strip is rolled forward and then back on the same line, as a roller works on site: it never turns round on
      // what it rolls. It comes onto the strip lined up with it (a painted stroke: its way); just back from the strip
      // beside, still facing the job's way, it eases over into this one as it rolls forward (overlapping the last).
      const face = Math.atan2(o.to.x - o.x, o.to.z - o.z), [lx, lz] = this.toLocal(o.x, o.z);
      // (the strip must be long enough to ease over that far without a hard turn: about 4.5 m along for each 1.6 m over)
      const L = Math.hypot(o.to.x - o.x, o.to.z - o.z);
      const beside = Math.abs(wrapAngle(face - this.heading)) < 0.5 && lz > -1.5 && lz < 2.5 && Math.abs(lx) < Math.min(6, 0.4 * L);
      if (!beside) steps.push({ k: 'drive', x: o.x, z: o.z, face, tol: 0.5 });
      steps.push(beside ? { k: 'drive', x: o.to.x, z: o.to.z, face, work: true, tool: this.rollTool, tol: 0.35, workRoute: false }
        : { k: 'drive', x: o.to.x, z: o.to.z, work: true, tool: this.rollTool, tol: 0.35 });
      steps.push({ k: 'drive', x: o.x, z: o.z, face, lane: true, work: true, tool: this.rollTool, tol: 0.35 });
      return steps;
    }
    if (d < 2.5) { [ux, uz] = this.fwd(); steps.push({ k: 'drive', x: pos.x + ux * 3, z: pos.z + uz * 3, work: true, tool: this.rollTool, tol: 0.3 }); }
    else steps.push({ k: 'drive', x: o.x, z: o.z, work: true, tool: this.rollTool, tol: 0.35 });
    steps.push(this.straight(-2.4, { work: true, tool: this.rollTool }));
    steps.push(this.straight(2.4, { work: true, tool: this.rollTool }));
    return steps;
  }
  // strips side by side, each rolled forward and back, all the same way round (a painted stroke: strip by strip from its
  // start outward, lanework.js sweepLanes). 1.6 apart under a 1.85 drum: each overlaps the last a little.
  planArea(poly) { return sweepLanes(this.planPasses(poly, 1.6, { ext0: 0.6, ext1: 0.6, oneWay: true }), this.planStroke); }
  // rolling back along the strip (lanework.js laneStep); every other drive as usual
  driveStep(dt, s) { return laneStep(this, dt, s, (d, q) => super.driveStep(d, q)); }

  // the drum evens out and presses down whatever it rolls over, leaving a smooth band
  rollTool(dt, v) {
    const av = Math.abs(v);
    if (av <= 1e-4) return 0.5;
    const h = this.heading, fx = Math.sin(h), fz = Math.cos(h);
    const C = this.local(0, 0.95);
    // rolling back over the strip it just rolled: where the band under the drum is already flat there is nothing to
    // press (and nothing for the ground to redraw), so it only rolls
    if (v < 0 && this.flatUnder(C.x, C.z, fx, fz)) { this.work = 0.6; return 0.65; }
    if (this.sand.inside(C.x, C.z, 0.8)) this.sand.flattenRect(C.x, C.z, fx, fz, 0.32, 0.95, 0.35);
    this.rollAcc += av;
    if (this.terrain && this.rollAcc > 0.1) {
      this.rollAcc = 0;
      if (this.sand.inside(C.x, C.z, 0.8)) this.terrain.stamp(C.x, C.z, h, 1.85, 0.12, 0.05);
    }
    this.work = 0.6;
    this.vibOn = VIB.hold;   // (the drum vibrates while it presses: animate)
    return 0.65;
  }

  // is the ground under the drum's band (0.95 either side of its middle, x, z) within 4 mm of level?
  flatUnder(x, z, fx, fz) {
    let lo = Infinity, hi = -Infinity;
    for (const [a, b] of [[0, 0], [0.3, 0.9], [-0.3, 0.9], [0.3, -0.9], [-0.3, -0.9]]) {
      const px = x + fx * a + fz * b, pz = z + fz * a - fx * b;
      if (!this.sand.inside(px, pz, 0.2)) return false;
      const g = this.sand.heightAt(px, pz);
      lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    return hi - lo < 0.004;
  }

  animate(dt) {
    const st = clamp(this.kappa * 1.1, -0.45, 0.45);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 4);
    this.front.rotation.y = this.steerVis;
    this.drum.rotation.x = this.travel / 0.55;
    this.wR.rotation.x = this.travel / 0.5;
    this.vibrate(dt);
  }

  // Row 103: a vibratory roller's drum shakes while it presses the ground: the drum buzzes in its yoke, the front frame
  // trembles with it, and dry ground beside the drum shivers up a little dust. It winds up and down over a moment, and
  // is still while it only drives (or rolls back over a band already flat). Motion only, no flashing.
  vibrate(dt) {
    this.vibOn = Math.max(0, this.vibOn - dt);
    const want = this.vibOn > 0 ? 1 : 0;
    this.vib += clamp(want - this.vib, -dt / VIB.wind, dt / VIB.wind);
    const D = this.drum, k = this.vib;
    if (D.userData.y0 === undefined) D.userData.y0 = D.position.y;
    if (k <= 0) { D.position.y = D.userData.y0; this.front.rotation.z = 0; return; }
    this.vibPh += dt * VIB.hz * TAU;
    D.position.y = D.userData.y0 + VIB.amp * k * Math.sin(this.vibPh);
    this.front.rotation.z = VIB.tremble * k * Math.sin(this.vibPh * 0.5 + 1);
    if ((this.vibDust -= dt) <= 0 && k > 0.8 && this.particles && this.sand) {
      this.vibDust = VIB.dust;
      ownDiceFor(() => {
        for (const sd of [-1.05, 1.05]) {
          const P = this.local(sd, 0.95);
          const S = this.sand;
          if (!S.inside(P.x, P.z, 0.3) || !this.particles.dust || S.sample(S.m, P.x, P.z) > 0.3 || S.sample(S.w, P.x, P.z) > 0.005) continue;
          this.particles.dust({ x: P.x, y: S.heightAt(P.x, P.z) + 0.05, z: P.z }, 1);
          this.vibPuffs = (this.vibPuffs || 0) + 1;
        }
      });
    }
  }
}

// ------------------------------------------------------------------ recipe
// What this machine is, in one place: its spec (size, speed, how much it holds), its weight and springs (HEFT), and
// the shared actions it does (actions.js). check.mjs builds every recipe before each push.
export const RECIPE = { cls: RoadRoller, spec: ROLLER, heft: HEFT.roller, actions: ['drive', 'survey', 'roll'] };
