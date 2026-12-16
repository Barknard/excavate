import * as THREE from 'three';
import { BUCKETERS, YIELD } from '../team.js';
import { AMB, BK, CH, DK, LR, ST, WH, Y, axle, box, cab, clamp, gridInside, lamp, loadKind, mat, mats, rbox, rod, stack, steerWheel, torus } from './kit.js';
import { Machine } from './machine.js';

// ======================================================================================================================
//                                     Trucks: dump truck, cement mixer, water truck
// ======================================================================================================================
export const TRUCK_COMMON = {
  steer: 'wheel', turnR: 3.0, pivot: -1.12, radius: 2.45, halfSize: { x: 1.14, y: 2.2, z: 2.33 }, boxOffset: { x: 0, y: 0, z: 0.06 },
  discs: [[1.25, 1.0], [-0.95, 1.12]], foot: { l: 1.4, w: 0.88 },
  prints: { pitch: 0.16, at: [[0.88, 1.35], [-0.88, 1.35], [0.88, -0.75], [-0.88, -0.75], [0.88, -1.5], [-0.88, -1.5]], w: 0.3, l: 0.06, a: 0.2 },
  dust: [[0.88, -1.9], [-0.88, -1.9]],
  hits: [[0, 1.3, 1.5], [0, 1.2, 0.0], [0, 1.2, -1.3]],
};
export function truckChassis(b, cabColor = Y) {
  const m = mats();
  for (const sx of [-1, 1]) b.add(box(0.14, 0.2, 4.15), DK, sx * 0.42, 0.62, 0.05);
  for (const z of [-1.8, -1.1, -0.2, 0.7]) b.add(box(0.84, 0.1, 0.1), DK, 0, 0.62, z, 0, 0, 0, false);
  b.add(rbox(1.92, 0.22, 0.18, 0.05), DK, 0, 0.5, 2.2);                             // bumper
  for (const sx of [-1, 1]) b.add(torus(0.05, 0.018, 8, 4), CH, sx * 0.5, 0.5, 2.3, Math.PI / 2, 0, 0, false);
  b.add(rbox(1.82, 0.42, 1.1, 0.06), cabColor, 0, 0.78, 1.55);                       // lower cab
  const roofY = cab(b, { y: 0.98, z: 1.55, w: 1.75, h: 0.9, d: 1.05, frame: cabColor, roof: cabColor, mirror: 2 });
  b.add(rbox(1.15, 0.36, 0.04, 0.02), DK, 0, 0.8, 2.1);
  b.addT(box(1.0, 0.3, 0.02), m.grille, 0, 0.8, 2.125);
  const l0 = lamp(b, 0.7, 0.76, 2.1), l1 = lamp(b, -0.7, 0.76, 2.1);
  for (const sx of [-1, 1]) {
    b.add(box(0.1, 0.06, 0.03), AMB, sx * 0.88, 0.76, 2.09, 0, 0, 0, false);
    b.add(box(0.3, 0.03, 0.18), DK, sx * 0.94, 0.45, 1.0);                          // steps
    b.add(box(0.42, 0.05, 0.95), DK, sx * 0.88, 0.94, 1.35);                        // front fenders
    b.add(box(0.42, 0.36, 0.03), BK, sx * 0.88, 0.42, -1.96);                       // mud flaps
    b.add(box(0.16, 0.1, 0.04), LR, sx * 0.72, 0.6, -2.18, 0, 0, 0, false);
    b.add(box(0.08, 0.1, 0.04), AMB, sx * 0.52, 0.6, -2.18, 0, 0, 0, false);
  }
  b.add(rod(0.2, 0.7, 14), CH, -0.82, 0.62, 0.4);                                    // fuel tank
  b.add(rod(0.21, 0.04, 14), DK, -0.82, 0.62, 0.06, 0, 0, 0, false);
  b.add(rod(0.21, 0.04, 14), DK, -0.82, 0.62, 0.74, 0, 0, 0, false);
  b.add(box(0.3, 0.3, 0.4), DK, 0.8, 0.6, 0.45);                                     // battery box
  b.add(rod(0.09, 0.5, 10), ST, 0.8, 0.6, -0.1);                                     // air tank
  b.add(box(1.8, 0.1, 0.08), DK, 0, 0.6, -2.16);                                     // rear light bar
  b.add(box(1.6, 0.1, 0.1), DK, 0, 0.42, -2.2);                                      // under-run bar
  const ex = stack(b, 0.75, 1.0, 0.9, 0.95, 0.06);
  const tail = { x: 0.72, y: 0.6, z: -2.2, w: 0.16, h: 0.1, rx: 0.52, rw: 0.08 };   // brake and reverse lights (kit.js tailMarkers)
  return { roofY, l0, l1, ex, tail };
}
export function truckWheels(root) {
  steerWheel(root, 'wFL', 0.88, 0.44, 0.32, 1.35, 1, WH);
  steerWheel(root, 'wFR', -0.88, 0.44, 0.32, 1.35, -1, WH);
  axle(root, 'wR1', [0.88, -0.88], 0.44, 0.4, -0.75, WH, { dual: true });
  axle(root, 'wR2', [0.88, -0.88], 0.44, 0.4, -1.5, WH, { dual: true });
}

export class TruckBase extends Machine {
  rig() {
    this.wFL = this.part('wFL'); this.wFR = this.part('wFR');
    this.spins = [this.part('wFLSpin'), this.part('wFRSpin'), this.part('wR1'), this.part('wR2')];
    this._bed = new THREE.Vector3();
    this.tilt = 0;
    this.rigMore();
  }
  rigMore() {}
  animate(dt) {
    const st = clamp(Math.atan(2.85 * this.kappa), -0.55, 0.55);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 5);
    this.wFL.rotation.y = this.wFR.rotation.y = this.steerVis;
    const a = this.travel / 0.44;
    for (const w of this.spins) w.rotation.x = a;
    this.animateMore(dt);
  }
  animateMore() {}
  // hauler API (dump truck and mixer)
  // (incoming: sand already on its way as grains thrown at the bed, grains.js)
  canReceive() { return this.capacity > 0 && this.state === 'ready' && !this.parked && this.tilt < 0.02 && this.load + (this.incoming || 0) < this.capacity - 1; }
  bedWorld() {
    this.root.updateMatrixWorld(true);
    return this._bed.set(...this.spec.bed).applyMatrix4(this.root.matrixWorld);
  }
  receive(vol, moist = 0, mat = 0) {
    const a = Math.max(0, Math.min(vol, this.capacity - this.load));
    if (a <= 0) return 0;
    this.loadMoist = (this.loadMoist * this.load + moist * a) / (this.load + a);
    loadKind(this, mat >= 0 && mat < 4 ? mat | 0 : 0, a);
    this.load += a;
    this.idle = 0;
    return a;
  }
  // an empty, idle truck goes and waits beside a digger that is working
  readyTick(dt) {
    if (!this.spec.helps) return;
    this.helpT = (this.helpT || 0) - dt;
    if (this.helpT > 0) return;
    this.helpT = 1;
    for (const o of this.fleet) if (o.dockWith === this) { this.idle = 0; return; }
    if (this.fleet.foreman && this.fleet.foreman.holdTruck(this)) return;   // waiting in line for its turn (foreman.js)
    if (this.load >= this.fillAt()) {
      if (this.incoming > 0.01) return;   // the last grains of a pour still in the air: they land in the bed first
      if (this.haulNext && this.job) this.haulNext();
      else if (this.dumpZone && this.dumpZone.length) {
        const z = this.dumpZone[this.dumpNext++ % this.dumpZone.length];
        const p = new THREE.Vector3(z.x, this.ground(z.x, z.z), z.z); p.order = true; p.area = true; p.haul = true;
        if (z.cells) p.cells = z.cells;
        this.atHelper = null; this.helpTries = 0;
        this.orders.push(p);
        if (this.job) this.job.tries = (this.job.tries || 0) + 1;   // a load on its way (counted off when it lands)
      }
      return;
    }
    const dig = this.findDigger();
    if (!dig) { this.atHelper = null; return; }
    this.idle = 0;
    const spot = this.helperSpot(dig);
    if (!spot) return;
    const pos = this.root.position;
    // there (or as near as it could get after a few goes): the helper may start loading
    const tries = this.helpTries || 0;
    if ((Math.hypot(spot.x - pos.x, spot.z - pos.z) < 1.5 || tries >= 3) && this.bedNear(dig)) { this.atHelper = dig; return; }
    // the spot beside the friend could not be reached: have the friend dig close to where the truck is instead
    if (tries >= 5 && this.job && this.job.mate === dig) { this.job.anchor = { x: pos.x, z: pos.z, near: true }; this.helpTries = 0; }
    this.atHelper = null;
    if (this.job && this.job.mate === dig) this.helpTries = (this.helpTries || 0) + 1;
    this.state = 'driving';
    this.steps = [];
    // (the lead-in point only from further off: a truck waiting in the foreman's line a few metres away drives straight in)
    const pos0 = this.root.position;
    if (spot.pre && !(this.job && this.job.side && Math.hypot(spot.x - pos0.x, spot.z - pos0.z) < 7)) this.steps.push({ k: 'drive', x: spot.pre[0], z: spot.pre[1], tol: 0.6 });
    this.steps.push({ k: 'drive', x: spot.x, z: spot.z, tol: 0.4, face: spot.face });
  }
  findDigger() {
    // the friend on its team first, whatever it is doing right now
    const mate = this.job && this.job.mate;
    if (mate && mate.root && !mate.parked && mate.state !== 'asleep' && mate.state !== 'sleeping') return mate;
    let best = null, bd = 28;
    const p = this.root.position;
    for (const o of this.fleet) {
      if (o === this || !o.root) continue;
      const isExc = typeof o.dig === 'function' && typeof o.digArea === 'function';
      const ok = (isExc && o.feedsTrucks && (o.state === 'digging' || (o.state === 'driving' && o.target)))
        || (o.kind === 'loader' && (o.state === 'working' || o.state === 'driving') && o.target);
      if (!ok) continue;
      const d = Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  helperSpot(dig) {
    const p = this.root.position, e = dig.root.position;
    const team = this.job && this.job.mate === dig;
    // bringing loads: wait on the side of the dig toward where the loads go, so the way there is clear
    const Z = team && this.job.kind === 'bring' && this.dumpZone && this.dumpZone.length ? this.dumpZone[this.dumpNext % this.dumpZone.length] : null;
    if (dig.kind === 'loader' || dig.kind === 'skidsteer') {
      const T = (team && this.job.src) || dig.target || e;
      // well clear of where it scoops and backs out (a bucket machine wedged against the truck cannot turn free)
      const far = team ? (dig.kind === 'skidsteer' ? 5.8 : 6.6) : (dig.kind === 'skidsteer' ? 4.4 : 5.5);
      let vx = p.x - T.x, vz = p.z - T.z;
      const d = Math.hypot(vx, vz);
      if (!Z) return this.vSpot(dig, T, far, p);
      let ux = vx, uz = vz, ul = d;
      if (Z) { ux = Z.x - T.x; uz = Z.z - T.z; ul = Math.hypot(ux, uz); }
      // already a short drive from the dig (on the right side): stay put (a truck that keeps shuffling only gets in the way)
      if (d > far - 1.5 && d < far + 2.5 && (!Z || vx * ux + vz * uz > 0.3 * d * ul)) return { x: p.x, z: p.z };
      if (ul > 0.1) { vx = ux / ul; vz = uz / ul; } else { vx = 1; vz = 0; }
      const [x, z] = this.clampXZ(T.x + vx * far, T.z + vz * far, 0.5);
      return { x, z };
    }
    // beside the excavator (or the backhoe's swing), broadside, bed in reach of its dump swing
    let dx, dz;
    const back = dig.kind === 'backhoe';
    const tgt = dig.target || (team && this.job.src);
    if (tgt) { dx = tgt.x - e.x; dz = tgt.z - e.z; } else { dx = Math.sin(dig.heading || 0) * (back ? -1 : 1); dz = Math.cos(dig.heading || 0) * (back ? -1 : 1); }
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    // still on its way: meet it where it will stand to dig, not where it is now
    const st = back ? 4.2 : 3.2;
    const e2 = tgt && dl > st + 2 ? { x: tgt.x - dx * st, z: tgt.z - dz * st } : e;
    const E = back ? { x: e2.x + dx * 1.62, z: e2.z + dz * 1.62 } : e2;   // the backhoe swings round a pivot behind its cab
    let sx = dz, sz = -dx;
    const R = Z || p;
    if ((R.x - E.x) * sx + (R.z - E.z) * sz < 0) { sx = -sx; sz = -sz; }
    // the foreman's loading side (double-side loading: one truck each side of the digger, foreman.js)
    const sd = team && this.job.side;
    if (sd && sx * sd.x + sz * sd.z < 0) { sx = -sx; sz = -sz; }
    // bodies now touch instead of passing through: close enough that the bed stays in the arm's dump reach (under 4 m
    // from the excavator's swing) even when the truck comes in nose first the other way, but clear of its tracks
    // the truck's middle goes level with the swing: it may drive in or back in, and either way the bed (a metre behind
    // the middle) stays in reach
    const lat = back ? 3.0 : 3.2;
    const [x, z] = this.clampXZ(E.x + sx * lat, E.z + sz * lat, 0.5);
    return { x, z, pre: this.clampXZ(x - dx * 3.5, z - dz * 3.5, 0.5) };
  }
  // Where a truck waits for a loader or skid steer (row 49, the V): beside the face it digs, a little back from it, its
  // side turned toward where the loader backs out to. The loader then backs straight out of the pile and turns on to the
  // truck, well under 90 degrees each way, and never has to come round behind itself.
  vSpot(dig, T, far, p) {
    const d = Math.hypot(p.x - T.x, p.z - T.z);
    // the way the loader faces the dig: taken once for a dig and kept while its dig spot only creeps along the strip
    // (a new spot a little on, or none at all while it backs out and tips), so the truck's spot does not swing about
    let U = this.vDir;
    if (U && U.m === dig) {
      if (T === dig.root.position || dig.dockWith) T = U.at;
      else if (Math.hypot(T.x - U.at.x, T.z - U.at.z) < 3.5) U.at = { x: T.x, z: T.z };
      else U = null;
    } else U = null;
    // no dig spot yet (it is still setting off): about where its bucket will be, a little ahead of it
    if (!U && T === dig.root.position) T = { x: T.x + Math.sin(dig.heading || 0) * 2.6, z: T.z + Math.cos(dig.heading || 0) * 2.6 };
    if (!U) {
      const e = dig.root.position;
      let ux = T.x - e.x, uz = T.z - e.z, ul = Math.hypot(ux, uz);
      if (ul < 1.2) { ux = Math.sin(dig.heading || 0); uz = Math.cos(dig.heading || 0); ul = 1; }
      U = this.vDir = { m: dig, ux: ux / ul, uz: uz / ul, at: { x: T.x, z: T.z } };
    }
    const ux = U.ux, uz = U.uz;
    // the side of the face the truck is on now (it keeps to it: no driving round the dig)
    let sx = uz, sz = -ux;
    if ((p.x - T.x) * sx + (p.z - T.z) * sz < 0) { sx = -sx; sz = -sz; }
    const A = 0.35, vx = sx * Math.cos(A) - ux * Math.sin(A), vz = sz * Math.cos(A) - uz * Math.sin(A);
    // already beside the face at about that distance, cab toward the face: it stays (it would only shuffle as the dig
    // spot creeps on). Not when it is parked back level with where the loader digs from, or cab to the rear: the loader
    // would line up for it right where it digs and turn round on the spot each time
    const rx = p.x - T.x, rz = p.z - T.z, along = rx * ux + rz * uz;
    if (d > far - 1.5 && d < far + 2.5 && (rx * vx + rz * vz) / d > 0.8 && along > -4.5 && Math.sin(this.heading) * ux + Math.cos(this.heading) * uz > 0.3) return { x: p.x, z: p.z };
    const [x, z] = this.clampXZ(T.x + vx * far, T.z + vz * far, 0.5);
    // its side toward the loader's back-out spot, cab toward the face (the bed then sits back by where the loader turns;
    // parked the other way round the loader lines up for it right where it digs)
    const bx = T.x - ux * 3.2, bz = T.z - uz * 3.2, nh = Math.atan2(bx - x, bz - z);
    const f1 = nh + Math.PI / 2, f2 = nh - Math.PI / 2;
    return { x, z, face: Math.sin(f1) * ux + Math.cos(f1) * uz > 0 ? f1 : f2 };
  }
  planArea(poly) {
    const spots = gridInside(poly, 2.2, 6);
    if (this.capacity > 0) { this.dumpZone = spots; this.dumpNext = 0; }
    return spots;
  }
  cancelOrders() { super.cancelOrders(); this.dumpZone = null; }
  // how full the bed gets before it drives off: about two goes of the friend filling it (a toddler should not wait long)
  fillAt() {
    const m = this.job && this.job.mate;
    return m && this.job.kind === 'bring' ? clamp((YIELD[m.kind] || 40) * 2, 56, this.capacity * 0.7) : this.capacity * 0.9;
  }
  // a helper waits for this before each scoop: parked beside it and ready to take sand
  readyForLoad(h) { return this.atHelper === h && this.canReceive() && this.bedNear(h); }
  // close enough for this friend to fill: in an arm's swing of a digger; a short drive for a bucket machine
  bedNear(h) {
    const b = this.bedWorld(), e = h.root.position;
    if (h.kind === 'backhoe') {
      // its arm swings from a pivot behind the cab and tips no further than this (else the sand goes on the ground)
      const px = e.x - Math.sin(h.heading) * 1.62, pz = e.z - Math.cos(h.heading) * 1.62;
      return Math.hypot(b.x - px, b.z - pz) < 4.3;
    }
    // an excavator tips into a bed under 4.5 m from its swing (any further and the sand lands beside the truck)
    return Math.hypot(b.x - e.x, b.z - e.z) < (BUCKETERS.includes(h.kind) ? 12 : 4.3);
  }
}

