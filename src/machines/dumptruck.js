import * as THREE from 'three';
import * as FD from '../fleetdetail.js';
import { DIGGERS, recruit, greet, helpOrder, letGo, areasOf, sourceSpot, haulAwaySpots } from '../team.js';
import { dropFor, sandSpots } from '../teamup.js';
import { TRUCK_COMMON, TruckBase, truckChassis, truckWheels } from './truckbase.js';
import { BL, CB, CH, DK, RD, Ram, ST, TAU, Y, box, clamp, ease, lampMarker, loadLook, marker, mats, pin, HEFT } from './kit.js';
import { LIM, _w } from './machine.js';

// ------------------------------------------------------------------ dump truck
const DUMP = {
  ...TRUCK_COMMON, kind: 'dumptruck', label: 'Dump Truck', action: 'haul', speed: 2.1, capacity: 140, helps: true,
  voice: { pitch: 0.72, gain: 0.5, kind: 'big' },
  bed: [0, 1.62, -0.75], PIV: [0, 0.95, -2.05],
};
export class DumpTruck extends TruckBase {
  static SPEC = DUMP;
  constructor(o) { super(o, DUMP); }
  onStop() {
    const t0 = this.tilt;
    if (t0 > 0.01) this.steps.push({ k: 'anim', dur: 1.2, fn(k) { this.tilt = t0 * (1 - ease(k)); return 0.5; } });
  }

  static buildTemplate() {
    const root = new THREE.Group();
    const b = new CB();
    const c = truckChassis(b, Y);
    FD.truck(b, 7);
    b.add(box(0.2, 0.18, 0.3), DK, 0, 0.8, -2.0);                                   // bed hinge
    b.add(box(0.3, 0.2, 0.25), DK, 0, 0.55, 0.5);                                   // ram mount
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
    truckWheels(root);
    // the tipper body
    const bed = new THREE.Group(); bed.name = 'bed';
    bed.position.set(...DUMP.PIV);
    const d = new CB();
    const BL = 2.6, BW = 1.95, BH2 = 0.62;
    d.add(box(BW, 0.08, BL), RD, 0, 0.04, BL / 2);
    for (const sx of [-1, 1]) {
      d.add(box(0.06, BH2, BL), RD, sx * (BW / 2 - 0.03), BH2 / 2 + 0.04, BL / 2);
      d.add(box(0.1, 0.08, BL + 0.05), DK, sx * (BW / 2 - 0.03), BH2 + 0.06, BL / 2);
      for (const z of [0.35, 0.95, 1.55, 2.15]) d.add(box(0.05, BH2, 0.08), DK, sx * (BW / 2 + 0.02), BH2 / 2 + 0.04, z);
      d.add(box(0.12, 0.1, BL), DK, sx * 0.42, -0.04, BL / 2);
    }
    d.add(box(BW, 1.04, 0.08), RD, 0, 0.52, BL);                                    // front wall
    d.add(box(BW, 0.06, 0.6), RD, 0, 1.04, BL + 0.28);                              // cab guard
    for (const x of [-0.6, 0, 0.6]) d.add(box(0.06, 0.06, 0.6), DK, x, 1.0, BL + 0.28, 0, 0, 0, false);
    d.add(box(BW + 0.06, 0.08, 0.08), DK, 0, 1.06, BL + 0.58);
    FD.dumpBed(d, BL, BW, BH2);
    d.build(bed);
    const gate = new THREE.Group(); gate.name = 'gate';
    gate.position.set(0, BH2 + 0.04, -0.02);
    const g = new CB();
    g.add(box(BW - 0.08, BH2, 0.06), RD, 0, -BH2 / 2, 0);
    g.add(box(BW - 0.08, 0.06, 0.08), DK, 0, -BH2 + 0.03, -0.02);
    for (const sx of [-1, 1]) g.add(pin(0.04, 0.14), ST, sx * (BW / 2 - 0.1), 0, 0);
    FD.dumpGate(g, BW, BH2);
    g.build(gate);
    bed.add(gate);
    const load = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10, 0, TAU, 0, Math.PI / 2), mats().sand);
    load.name = 'loadMesh'; load.visible = false; load.castShadow = true;
    load.position.set(0, 0.08, BL / 2);
    bed.add(load);
    root.add(bed);
    return root;
  }

  // ---------- teamwork ----------
  // A job is either 'bring' (loads of sand to where it was sent, filled by a digging friend it calls over) or 'away'
  // (carrying a digger's sand away from the digger's painted area). this.dumpZone holds where the loads go.
  // A tap: bring a load of sand here (a bed that is already partly full goes there straight away).
  command(world) {
    if (this.parked) return false;
    if (this.job && this.job.kind === 'away') this.endJob();
    const [x, z] = this.clampXZ(world.x, world.z, 0.5);
    this.bring([{ x, z, cells: null }], 1);
    return true;
  }
  // a painted area is where the loads go: one load for each part of it (up to three); the paint fades as each lands
  planArea(reg) {
    if (this.job && this.job.kind === 'away') this.endJob();
    const zone = reg.cover(2.2, 6, 1.5);
    reg.assign(zone);
    this.bring(zone, clamp(zone.length, 1, 3), true);
    return [];
  }
  bring(spots, loads, isArea = false) {
    let j = this.job;
    if (!j) { j = this.job = { kind: 'bring', left: 0, mate: null, src: null, tryT: 0, lonely: 0 }; this.dumpZone = []; this.dumpNext = 0; }
    if (!this.dumpZone) { this.dumpZone = []; this.dumpNext = 0; }
    for (const s of spots) this.dumpZone.push(s);
    if (isArea) j.area = this.area;
    j.left = Math.min(8, j.left + loads);
    j.tryT = 0;
    if (this.load > this.capacity * 0.1 && !this.hauling()) this.haulNext();
    this.idle = 0;
    if (this.state === 'asleep' || this.state === 'sleeping') this.wake();
    else if (this.state === 'ready' && this.orders.length) this.nextOrder();
  }
  hauling() { return this.orders.some((o) => o.haul) || !!(this.target && this.target.haul); }
  haulNext() {
    const j = this.job;
    let z = this.dumpZone && this.dumpZone.length ? this.dumpZone[this.dumpNext++ % this.dumpZone.length] : null;
    if (j) j.tries = (j.tries || 0) + 1;
    if (!z || (j && j.tries > 4)) {
      // could not get through to where the loads go after several goes: tip it just behind, here
      const [fx, fz] = this.fwd(), q = this.root.position;
      const [x, zz] = this.clampXZ(q.x - fx * 3.2, q.z - fz * 3.2, 0.5);
      z = { x, z: zz, cells: null };
    }
    const p = new THREE.Vector3(z.x, this.ground(z.x, z.z), z.z); p.order = true; p.area = true; p.haul = true;
    if (z.cells) p.cells = z.cells;
    this.orders.push(p);
    this.atHelper = null; this.helpTries = 0;
  }
  // a load has landed: the bed went from carrying sand to (nearly) empty
  landed() {
    const j = this.job;
    if (this.load > this.capacity * 0.1) { j.bedFull = true; return false; }
    if (this.load > this.capacity * 0.05 || !j.bedFull) return false;
    j.bedFull = false; j.tries = 0;
    return true;
  }
  // called by a digger that has a painted area and nobody to carry its sand
  haulAway(dig) {
    if (this.job || this.parked || !dig.area) return false;
    const F = dropFor(dig, this);   // the team's unload flag (teamup.js), if the child planted one
    const zone = F ? sandSpots(F, this.sand) : haulAwaySpots(this.sand, this.fleet, dig.area);
    if (!zone.length) return false;
    this.job = { kind: 'away', mate: dig, left: Infinity, src: null };
    dig.haulMate = this;
    this.dumpZone = zone; this.dumpNext = 0;
    greet(this.fleet, dig, this);
    return true;
  }
  endJob() {
    const j = this.job;
    if (!j) return;
    this.job = null;
    if (j.mate) { if (j.mate.helping === this) letGo(j.mate); if (j.mate.haulMate === this) j.mate.haulMate = null; }
    this.atHelper = null; this.helpTries = 0;
    if (!this.hauling()) this.dumpZone = null;
  }
  cancelOrders() { this.endJob(); super.cancelOrders(); }
  update(dt, time) { if (this.job) this.teamTick(Math.min(dt, 0.05)); return super.update(dt, time); }
  // a few times a second: keep the friend busy, call one if there is none, and end the job when it is done
  teamTick(dt) {
    const j = this.job;
    this.teamT = (this.teamT || 0) - dt;
    if (this.teamT > 0) return;
    this.teamT = 0.25;
    if (this.parked || this.parkWanted || this.state === 'asleep' || this.state === 'sleeping') { this.endJob(); return; }
    const hauling = this.hauling(), m = j.mate;
    if (this.landed() && j.kind === 'bring') j.left--;
    if (j.kind === 'away') {
      const busy = m && !m.parked && m.state !== 'asleep' && m.state !== 'sleeping' && (m.orders.some((o) => o.area) || !!(m.target && m.target.area));
      if (busy) { this.idle = 0; return; }
      // the digger has finished: take what is in the bed away, then the job is over
      if (hauling) return;
      if (this.load > this.capacity * 0.1) { if (this.state === 'ready') { this.haulNext(); this.nextOrder(); } return; }
      this.endJob();
      return;
    }
    // loads still to fill (one on its way counts as done): none left lets the friend go; the job ends once the bed is empty
    if (j.left - (hauling ? 1 : 0) <= 0) {
      if (m) { letGo(m); j.mate = null; }
      if (hauling) return;
      if (this.load > this.capacity * 0.1) { if (this.state === 'ready') { this.haulNext(); this.nextOrder(); } return; }
      this.endJob();
      return;
    }
    if (m && (m.helping !== this || m.parked)) j.mate = null;   // the child gave the helper its own job
    if (!j.mate) {
      j.tryT -= 0.25; j.skipT = (j.skipT || 0) - 0.25;
      if (j.tryT <= 0) {
        j.tryT = 2;
        const p = this.root.position, h = recruit(this.fleet, p.x, p.z, DIGGERS, (o) => o !== j.skip || (j.skipT || 0) <= 0);
        if (h) { j.mate = h; j.everMate = true; h.helping = this; j.src = null; this.helpTries = 0; greet(this.fleet, this, h); }
      }
      if (!j.mate) {
        // nobody free to help for a while: take what is in the bed (it may still wait beside a digger at work)
        j.lonely += 0.25;
        if (j.lonely > 8 && !hauling && this.state === 'ready' && this.load > this.capacity * 0.1) { j.lonely = 0; this.haulNext(); this.nextOrder(); }
        // nobody at all to fill it and an empty bed: just drive over there (a tap still does something), then stop
        else if (j.lonely > 6 && !hauling && this.state === 'ready' && !j.everMate) { j.left = 0; this.haulNext(); this.nextOrder(); }
        return;
      }
    }
    j.lonely = 0;
    const h = j.mate;
    h.idle = 0; this.idle = 0;
    // a friend that has not moved or scooped for a long while is stuck: let it go and look for another
    const hp = h.root.position, w = j.watch;
    if (!w || w.h !== h || Math.hypot(hp.x - w.x, hp.z - w.z) > 0.4 || Math.abs(h.load - w.load) > 0.5 || this.hauling() || this.atHelper !== h) {
      j.watch = { h, x: hp.x, z: hp.z, load: h.load, t: 0 };
    } else if ((w.t += 0.25) > 30) {
      letGo(h); j.mate = null; j.skip = h; j.skipT = 40; j.watch = null;
      return;
    }
    // one scoop at a time, where the sand is, a little way from where the loads are going
    const pending = h.orders.some((o) => o.help === this) || !!(h.target && h.target.help === this);
    if (pending || h.state === 'waking') return;
    // the last go brought nothing (out of reach, a wall, a hole): two of those and it digs somewhere new
    const got = this.load + h.load;
    if (j.gave !== undefined && !this.hauling()) j.dry = Math.abs(got - j.gave) > 1 ? 0 : (j.dry || 0) + 1;
    j.gave = got;
    if (j.dry >= 2 && j.anchor) { (j.shun || (j.shun = [])).push(j.anchor); if (j.shun.length > 4) j.shun.shift(); j.anchor = null; j.dry = 0; }
    const avoid = areasOf(this.fleet), Z = this.dumpZone[this.dumpNext % this.dumpZone.length];
    // dig round one spot (the anchor) so the friend and the truck stay put; a truck that could not get beside the
    // friend sets the anchor near itself instead
    const A = j.anchor;
    let s = A ? sourceSpot(this.sand, this.fleet, A.x, A.z, A.near ? { r0: 3.5, r1: 6, step: 0.75, avoid, keep: [h], shun: j.shun } : { r1: 1.8, step: 0.6, avoid, keep: [h], from: j.src || A }) : null;
    const fresh = !s || A.near;
    if (!s) s = sourceSpot(this.sand, this.fleet, Z.x, Z.z, { r0: 5.5, r1: 10, step: 1, avoid, keep: [h], shun: j.shun });
    if (s) { if (fresh) j.anchor = { x: s.x, z: s.z }; j.src = s; helpOrder(h, s.x, s.z, this); }
  }

  rigMore() {
    this.bed = this.part('bed'); this.gate = this.part('gate'); this.loadMesh = this.part('loadMesh');
    this.bedRam = new Ram(this.model, 0.1, 0.5, CH);
    this._a = new THREE.Vector3(0, 0.5, 0.5); this._b = new THREE.Vector3();
    this.applyBed();
  }
  applyBed() {
    const th = -this.tilt, P = DUMP.PIV;
    this.bed.rotation.x = th;
    this.gate.rotation.x = Math.min(0.9, this.tilt * 1.4);
    const y0 = -0.02, z0 = 2.3;
    this._b.set(0, P[1] + y0 * Math.cos(th) - z0 * Math.sin(th), P[2] + y0 * Math.sin(th) + z0 * Math.cos(th));
    this.bedRam.set(this._a, this._b);
    const f = this.load / this.capacity;
    this.loadMesh.visible = f > 0.004;
    if (this.loadMesh.visible) { this.loadMesh.scale.set(0.9, 0.08 + 0.75 * Math.pow(f, 0.8), 1.25 * (0.55 + 0.45 * Math.min(1, f * 2))); this.loadMesh.material = loadLook(this.loadMat); }
  }
  // the heap in the bed stays roughly level as the truck tips over bumps, and wobbles a moment after a jolt
  sloshLoad(dt) {
    const sl = this.sl || (this.sl = { x: 0, vx: 0, z: 0, vz: 0 });
    const flat = this.tilt < 0.02 ? 1 : 0;
    const tx = flat * clamp(-this.pitch * 0.45, -0.18, 0.18), tz = flat * clamp(-this.roll * 0.45, -0.18, 0.18);
    const w2 = 120, c = 9;
    sl.vx += (w2 * (tx - sl.x) - c * sl.vx) * dt; sl.x += sl.vx * dt;
    sl.vz += (w2 * (tz - sl.z) - c * sl.vz) * dt; sl.z += sl.vz * dt;
    this.loadMesh.rotation.x = sl.x; this.loadMesh.rotation.z = sl.z;
  }

  plan(o) {
    return [
      ...this.approachRear(o, 2.75),
      { k: 'anim', dur: 2.4, fn(k, dt) { this.tilt = ease(k) * 0.95; this.pour(dt); this.work = 0.8; return 0.85; } },
      { k: 'anim', dur: 1.6, fn(k, dt) { this.pour(dt, 1.6); this.work = 0.6; return 0.7; } },
      { k: 'anim', dur: 2.0, fn(k, dt, s) { if (!s.flushed) { s.flushed = true; this.pour(0, 1, true); } this.tilt = (1 - ease(k)) * 0.95; this.work = 0.6; return 0.6; } },
      this.straight(1.8),
    ];
  }
  // sand slides out of the tipped bed behind the truck
  pour(dt, boost = 1, all = false) {
    if (this.load <= 0 || (this.tilt < 0.3 && !all)) return;
    const out = all ? this.load : Math.min(this.load, this.capacity * dt / 3.2 * boost * clamp((this.tilt - 0.3) / 0.5, 0.2, 1.4));
    const P = this.local(0, -2.45 - this.tilt * 0.5);
    this.sand.addMound(clamp(P.x, -LIM - 1, LIM + 1), clamp(P.z, -LIM - 1, LIM + 1), 0.75, out, this.loadMoist, this.loadMat);
    this.load = Math.max(0, this.load - out);
    const T = this.local((Math.random() - 0.5) * 1.4, -2.15);
    _w.set(T.x, this.root.position.y + 0.95, T.z);
    this.particles.pour(_w, this.ground(P.x, P.z), 5, this.loadMoist, this.loadMat);
    if (this.loadMat !== 2 && Math.random() < dt * 8) { _w.set(P.x, this.ground(P.x, P.z) + 0.1, P.z); this.particles.dust(_w, 1); }
  }
  dropLoad() { /* the load stays in the bed */ }
  animateMore(dt) { this.applyBed(); this.sloshLoad(Math.min(dt, 0.05)); }
}

// ------------------------------------------------------------------ recipe
// What this machine is, in one place: its spec (size, speed, how much it holds), its weight and springs (HEFT), and
// the shared actions it does (actions.js). check.mjs builds every recipe before each push.
export const RECIPE = { cls: DumpTruck, spec: DUMP, heft: HEFT.dumptruck, actions: ['drive', 'survey', 'haul', 'dump'] };
