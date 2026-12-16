import * as THREE from 'three';
import { Machine } from './machine.js';
import { BK, CB, CH, DK, LR, OR, ST, WH, Y, YD, AMB, axle, box, cab, clamp, cyl, lamp, lampMarker, marker, mats, rbox, steerWheel, HEFT } from './kit.js';

// ======================================================================================================================
//                                              Site pickup (the site manager)
// ======================================================================================================================
// The site manager's pickup truck: a white Silverado-style pickup with a yellow stripe, an amber light on the roof,
// two traffic cones and a toolbox in the bed. It never digs or carries sand. It is the boss's truck:
//   - a quick build: once the plan is placed (buildjob.js), it drives the site first, a short loop with a few stops,
//     and at each stop it has a look at the ground (a soft ring spreads out under it while it looks). What it finds
//     (the kinds of ground, rock, how wet, standing water, how bumpy, rocks and trees lying there) goes to the foreman
//     (foreman.js), who puts the steps in order and shows them as picture cards (sitecards.js); then the fleet builds.
//   - a painted patch: the same survey of the patch, then the foreman plans the work for it (break rock, fell trees,
//     dig the high spots, spread, grade, wet if dry, roll) and hands the steps out one after the other on the radio.
//   - a tap on the sand: it just drives there, like any machine.
// Cheap: one template merged like every other machine (createFleet's mergeMachine), and the look ring is one small
// mesh shown only while it looks.
//
// API (on top of the shared Machine API, vehicles.js head):
//   surveyArea(region, done(found, complete)) -> true   drive the area and look at it; done is called once, with the
//                       foreman's findings (foreman.js newFound) and whether every stop was looked at
//   surveying (the survey under way, or null)       found (the findings so far)
const PICK = {
  kind: 'pickup', label: 'Site Pickup', action: 'survey', steer: 'wheel', speed: 2.7, turnR: 2.4, climb: 0.5, wade: 0.3, helps: false, capacity: 0,
  radius: 2.0, halfSize: { x: 0.92, y: 2.05, z: 1.98 }, boxOffset: { x: 0, y: 0, z: -0.04 },
  discs: [[0.95, 0.92], [-0.95, 0.92]], foot: { l: 1.1, w: 0.76 },
  voice: { pitch: 1.18, gain: 0.32, kind: 'diesel' },
  prints: { pitch: 0.16, at: [[0.76, 1.15], [-0.76, 1.15], [0.76, -1.05], [-0.76, -1.05]], w: 0.26, l: 0.06, a: 0.16 },
  dust: [[0.76, -1.45], [-0.76, -1.45]],
  hits: [[0, 1.15, 1.2], [0, 1.45, 0], [0, 1.15, -1.2]],
  beaconScale: 0.85,
};
// its springs: light and bouncy, a little lean in the turns (the other machines' weights are in kit.js HEFT)
if (!HEFT.pickup) HEFT.pickup = { mass: 0.7, spread: 1.0, bounce: 1.2, lean: 0.14, freq: 2.9, damp: 0.28, ruts: true };

const LOOK = 1.6;          // seconds it stands and looks at each stop
const STOPS_MAX = 4;       // a few stops round the area, never more
const RING_R = 3.2;        // how far the look ring spreads

export class PickupTruck extends Machine {
  static SPEC = PICK;
  constructor(o) { super(o, PICK); this.surveying = null; this.found = null; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    // ladder frame and the body: one long white shell from the front bumper to the tailgate, a yellow stripe along it
    for (const sx of [-1, 1]) b.add(box(0.12, 0.14, 3.4), DK, sx * 0.4, 0.5, -0.05);
    b.add(rbox(1.64, 0.4, 3.76, 0.08), WH, 0, 0.8, -0.05);
    b.add(box(1.665, 0.09, 3.62), Y, 0, 0.84, -0.05, 0, 0, 0, false);
    // the hood, a touch lower than the cab's sills, with a bulge down the middle
    b.add(rbox(1.6, 0.2, 1.16, 0.08), WH, 0, 1.08, 1.2);
    b.add(rbox(0.6, 0.06, 1.0, 0.03), WH, 0, 1.19, 1.18);
    // the front: a big dark grille with a chrome bar, chrome bumper, headlights and amber corner lights
    b.add(rbox(1.3, 0.38, 0.06, 0.03), DK, 0, 0.88, 1.8);
    b.addT(box(1.16, 0.28, 0.02), m.grille, 0, 0.87, 1.835);
    b.add(box(1.24, 0.05, 0.03), CH, 0, 0.88, 1.85, 0, 0, 0, false);
    b.add(rbox(1.72, 0.16, 0.18, 0.05), CH, 0, 0.6, 1.87);
    b.add(rbox(1.72, 0.14, 0.16, 0.05), CH, 0, 0.6, -1.97);
    const l0 = lamp(b, 0.62, 0.95, 1.82), l1 = lamp(b, -0.62, 0.95, 1.82);
    for (const sx of [-1, 1]) {
      b.add(box(0.12, 0.06, 0.03), AMB, sx * 0.74, 0.78, 1.83, 0, 0, 0, false);
      b.add(box(0.1, 0.24, 0.04), LR, sx * 0.74, 0.9, -1.96, 0, 0, 0, false);       // tail lights
      b.add(box(0.12, 0.1, 1.0), DK, sx * 0.84, 0.86, 1.12);                        // wheel arch flares
      b.add(box(0.12, 0.1, 1.0), DK, sx * 0.84, 0.86, -1.04);
      b.add(box(0.16, 0.05, 1.05), DK, sx * 0.88, 0.58, 0.04);                       // running boards
      b.add(box(0.3, 0.26, 0.03), BK, sx * 0.72, 0.5, -1.62, 0, 0, 0, false);       // mud flaps
    }
    // the cab: glass all round, the site manager at the wheel (detail.js driver), mirrors both sides
    const roofY = cab(b, { y: 1.0, z: 0.02, w: 1.52, h: 0.74, d: 1.18, frame: WH, roof: WH, mirror: 2 });
    // the light bar on the roof: a dark rail the amber beacon sits on
    b.add(rbox(1.1, 0.07, 0.24, 0.03), DK, 0, roofY + 0.03, 0.1);
    for (const sx of [-1, 1]) b.add(box(0.06, 0.08, 0.06), DK, sx * 0.48, roofY + 0.0, 0.1, 0, 0, 0, false);
    // the bed: a dark floor, white sides and tailgate with dark rail caps, a cab guard
    b.add(box(1.5, 0.04, 1.28), DK, 0, 1.01, -1.26);
    for (const sx of [-1, 1]) {
      b.add(rbox(0.07, 0.36, 1.32, 0.03), WH, sx * 0.785, 1.18, -1.27);
      b.add(box(0.1, 0.03, 1.32), DK, sx * 0.785, 1.375, -1.27, 0, 0, 0, false);
    }
    b.add(rbox(1.6, 0.36, 0.07, 0.03), WH, 0, 1.18, -1.92);
    b.add(box(1.6, 0.03, 0.1), DK, 0, 1.375, -1.92, 0, 0, 0, false);
    b.add(box(0.36, 0.05, 0.02), CH, 0, 1.24, -1.96, 0, 0, 0, false);              // tailgate handle
    b.add(box(1.5, 0.3, 0.04), DK, 0, 1.18, -0.6);                                  // front wall of the bed
    // in the bed: two traffic cones (orange, a white band) and a yellow toolbox
    for (const [x, z] of [[0.38, -1.52], [0.08, -1.7]]) {
      b.add(box(0.26, 0.03, 0.26), OR, x, 1.045, z);
      b.add(cyl(0.11, 0.3, 10, 0.025), OR, x, 1.2, z);
      b.add(cyl(0.076, 0.06, 10, 0.055), WH, x, 1.22, z, 0, 0, 0, false);
    }
    b.add(rbox(0.5, 0.2, 0.26, 0.03), Y, -0.42, 1.13, -0.95);
    b.add(box(0.2, 0.03, 0.04), DK, -0.42, 1.245, -0.95, 0, 0, 0, false);
    b.add(rbox(0.12, 0.06, 0.08, 0.02), YD, -0.42, 1.27, -0.95, 0, 0, 0, false);
    // the tailpipe under the back bumper
    b.add(cyl(0.035, 0.24, 8).rotateX(Math.PI / 2), ST, -0.52, 0.42, -1.92, 0, 0, 0, false);
    b.build(root);
    marker(root, 'beaconAt', 0, roofY + 0.07, 0.1);
    marker(root, 'exhaustAt', -0.52, 0.42, -2.06);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);
    steerWheel(root, 'wFL', 0.76, 0.4, 0.3, 1.15, 1, ST);
    steerWheel(root, 'wFR', -0.76, 0.4, 0.3, 1.15, -1, ST);
    axle(root, 'wR', [0.76, -0.76], 0.4, 0.3, -1.05, ST);
    return root;
  }

  rig() {
    this.wFL = this.part('wFL'); this.wFR = this.part('wFR');
    this.spins = [this.part('wFLSpin'), this.part('wFRSpin'), this.part('wR')];
  }

  animate(dt) {
    const st = clamp(Math.atan(2.2 * this.kappa), -0.55, 0.55);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 5);
    this.wFL.rotation.y = this.wFR.rotation.y = this.steerVis;
    const a = this.travel / 0.4;
    for (const w of this.spins) w.rotation.x = a;
    this.ringTick(dt);
  }

  // ------------------------------------------------------------------ the survey
  // a quick build (buildjob.js) or a painted patch (workArea): drive round it, stopping to look a few times
  surveyArea(shape, done = null) {
    const F = this.fleet.foreman;
    if (this.parked || !F) return false;
    this.surveying = { done, F, found: F.newFound(), stops: 0, looked: 0, quiet: !!done };
    this.found = this.surveying.found;
    if (!super.workArea(shape)) { this.surveying = null; return false; }
    if (this.surveying.quiet && this.area) { for (const c of this.area.list) { this.area.want[c] = 0; this.area.cur[c] = 0; } this.area.easing = false; this.area.fadeV++; }
    this.surveying.stops = this.orders.filter((o) => o.area).length + (this.target && this.target.area ? 1 : 0);
    return true;
  }
  // painted with the brush: survey the patch, then the foreman plans its work (foreman.js planPatch)
  workArea(shape) {
    if (this.surveying && this.area) return false;   // one survey at a time
    return this.surveyArea(shape, null);
  }
  // a few stops round the area, each looking at the part of it nearest to it
  planArea(reg) {
    const I = reg.info(), cells = reg.list;
    const ra = Math.max(1, (I.amax - I.amin) / 2), rb = Math.max(1, (I.bmax - I.bmin) / 2);
    const n = clamp(Math.round((ra + rb) / 4.5) + 1, 2, STOPS_MAX);
    const pos = this.root.position, p0 = Math.atan2((pos.x - I.cx) * I.bx + (pos.z - I.cz) * I.bz, (pos.x - I.cx) * I.ax + (pos.z - I.cz) * I.az);
    const stops = [];
    for (let k = 0; k < n; k++) {
      const t = p0 + k / n * Math.PI * 2, a = Math.cos(t) * ra * 0.6, b2 = Math.sin(t) * rb * 0.6;
      const [x, z] = this.clampXZ(I.cx + I.ax * a + I.bx * b2, I.cz + I.az * a + I.bz * b2, 1);
      stops.push({ x, z, cells: [], seq: k });
    }
    // each cell goes to the stop nearest to it
    for (const c of cells) {
      const x = reg.cx(c), z = reg.cz(c);
      let best = stops[0], bd = Infinity;
      for (const s of stops) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
      best.cells.push(c);
    }
    // (the stops are taken nearest first from where the truck is: round the loop)
    return stops.filter((s) => s.cells.length);
  }
  plan(o) {
    if (!o.area) return [{ k: 'drive', x: o.x, z: o.z, tol: 0.5 }];
    return [
      { k: 'drive', x: o.x, z: o.z, tol: 1.0 },
      { k: 'anim', dur: LOOK, fn(k, dt, s) { return this.lookStep(k, s); } },
    ];
  }
  // stands and looks: the ring spreads under it, and at the end it has seen this stop's cells
  lookStep(k, s) {
    this.ringT = k;
    if (k >= 1 && !s.seen) {
      s.seen = true;
      const S = this.surveying, T = this.target;
      if (S && T && T.cells && this.area) { S.F.sample(this.area, T.cells, S.found); S.looked++; }
    }
    this.work = 0.25;
    return 0.3;
  }
  orderDone(T) {
    const S = this.surveying;
    if (S && T && T.area && !this.orders.some((o) => o.area)) this.endSurvey(true);
  }
  // the survey is over (all stops looked at, or the child took the truck away): the foreman gets what it found
  endSurvey(complete) {
    const S = this.surveying;
    if (!S) return;
    this.surveying = null;
    const reg = this.area;
    this.area = null; this.keepClear = null;
    if (S.done) S.done(S.found, complete);
    else if (reg && complete) S.F.planPatch(reg, S.found, this);
    if (complete && reg) this.standClear(reg);
  }
  // done looking: it drives a little way off the area and waits there, out of the crew's way, watching
  standClear(reg) {
    if (this.parked || !reg.count) return;
    const I = reg.info(), p = this.root.position;
    let ux = p.x - I.cx, uz = p.z - I.cz;
    const d = Math.hypot(ux, uz);
    if (d < 0.5) { ux = I.bx; uz = I.bz; } else { ux /= d; uz /= d; }
    const R = Math.max(I.amax - I.amin, I.bmax - I.bmin) / 2 + 3.6;
    const [x, z] = this.clampXZ(I.cx + ux * R, I.cz + uz * R, 1.5);
    this.goTo(new THREE.Vector3(x, 0, z));
  }
  cancelOrders() {
    const S = this.surveying;
    super.cancelOrders();
    if (S) this.endSurvey(false);
  }
  stopNow() { super.stopNow(); this.ringT = 0; }

  // the look ring: a soft circle on the ground spreading out from under the truck, once per stop
  ringTick() {
    const k = this.ringT || 0;
    if (!this.ring) {
      if (k <= 0) return;
      const g = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
      this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd25a, transparent: true, opacity: 0, depthWrite: false });
      this.ring = new THREE.Mesh(g, this.ringMat);
      this.ring.renderOrder = 2;
      this.ring.frustumCulled = false;
      this.root.parent ? this.root.parent.add(this.ring) : this.root.add(this.ring);
    }
    const on = k > 0 && k < 1 && this.state === 'working';
    this.ring.visible = on;
    if (!on) { this.ringT = 0; return; }
    const p = this.root.position, r = 0.8 + k * RING_R;
    if (this.ring.parent === this.root) this.ring.position.set(0, 0.06, 0);
    else this.ring.position.set(p.x, this.ground(p.x, p.z) + 0.06, p.z);
    this.ring.scale.set(r, 1, r);
    this.ringMat.opacity = 0.55 * Math.sin(Math.PI * k);
  }
}

// ------------------------------------------------------------------ recipe
// What this machine is, in one place: its spec (size, speed), its weight and springs (HEFT), and the shared actions
// it does (actions.js). check.mjs builds every recipe before each push.
export const RECIPE = { cls: PickupTruck, spec: PICK, heft: HEFT.pickup, actions: ['drive', 'survey'] };
