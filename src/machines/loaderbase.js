import * as THREE from 'three';
import * as D from '../detail.js';
import * as FD from '../fleetdetail.js';
import { standOff } from '../contact.js';
import { ST, Y, YD, box, clamp, cyl, ease, lerp, loadKind, loadLook, mats, pin, pointInPolygon, profile } from './kit.js';
import { LIM, Machine, _w } from './machine.js';

// ======================================================================================================================
//                                     Loaders: wheel loader and skid steer share the scoop brain
// ======================================================================================================================
export function loaderBucket(b, w, s = 1, teeth = 7) {
  const outer = [[-0.12, 0.42], [-0.16, 0.1], [-0.1, -0.22], [0.08, -0.38], [0.4, -0.42], [0.72, -0.42]].map(([z, y]) => [z * s, y * s]);
  const inner = outer.map(([z, y]) => [0.26 * s + (z - 0.26 * s) * 0.86, (y) * 0.86 + 0.01 * s]).reverse();
  b.add(profile([...outer, ...inner], w, 0.012), Y);
  for (const sx of [-1, 1]) b.add(profile([...outer, [0.3 * s, 0.35 * s]], 0.04, 0.008), YD, sx * (w / 2), 0, 0);
  b.add(box(w, 0.04 * s, 0.14 * s), ST, 0, -0.41 * s, 0.66 * s);                  // cutting edge
  for (let k = 0; k < teeth; k++) b.add(cyl(0.035 * s, 0.14 * s, 6, 0.01).rotateX(Math.PI / 2), ST, -w / 2 + w * (k + 0.5) / teeth, -0.41 * s, 0.78 * s, 0, 0, 0, false);
  b.add(box(w, 0.05 * s, 0.18 * s), Y, 0, 0.43 * s, -0.08 * s);                    // spill guard
  for (const x of [-w * 0.3, w * 0.3]) b.add(box(0.05, 0.55 * s, 0.08 * s), YD, x, 0.1 * s, -0.16 * s, 0, 0, 0, false);
  for (const x of [-0.5 * s, 0.5 * s]) b.add(pin(0.06 * s, 0.26 * s), ST, x, 0, 0);
  b.add(pin(0.05 * s, 0.24 * s), ST, 0, 0.36 * s, -0.12 * s);
  FD.loaderBucket(b, w, s, teeth);
}
export function loadBlob(parent, s, w) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mats().sand);
  mesh.name = 'loadMesh'; mesh.castShadow = true; mesh.visible = false;
  mesh.position.set(0, -0.1 * s, 0.3 * s);
  mesh.userData.w = w;
  parent.add(mesh);
}

export class LoaderBase extends Machine {
  constructor(o, spec) {
    super(o, spec);
    this.armA = spec.L.C[0]; this.tilt = spec.L.C[1];
    this.dockWith = null;
    this.applyArms();
  }
  rig() {
    this.arms = this.part('arms');
    this.bucket = this.part('bucket');
    this.loadMesh = this.part('loadMesh');
    this.rigMore();
  }
  rigMore() {}
  // lip position relative to the machine for an arm angle and a bucket tilt: [z, y]
  lipLocal(a, t) {
    const L = this.spec.L;
    const pz = L.pivot[1] + L.armL * Math.cos(a), py = L.pivot[0] + L.armL * Math.sin(a);
    const [lz, ly] = L.lip;
    return [pz + lz * Math.cos(t) - ly * Math.sin(t), py + ly * Math.cos(t) + lz * Math.sin(t)];
  }
  poseStep(P, dur) {
    return { k: 'anim', dur, fn(k, dt, s) {
      if (s.from === undefined) s.from = [this.armA, this.tilt];
      const e = ease(k);
      this.armA = lerp(s.from[0], P[0], e); this.tilt = lerp(s.from[1], P[1], e);
      this.work = 0.6;
      return 0.55;
    } };
  }
  plan(o) {
    const L = this.spec.L;
    const lipG = this.lipLocal(L.G[0], L.G[1])[0];
    // the bucket's lip starts just short of the tapped spot and pushes on a little past it, so the bite is centred on
    // the tap (a bucket that fills up early, against a dune, used to take its whole load well short of the spot)
    const pre = Math.min(0.4, L.run * 0.5), runLen = Math.min(L.run, pre + 0.7);
    const steps = [this.poseStep(L.C, 0.4)];
    steps.push(...this.approachFront(o, lipG + pre));
    if (o.help) steps.push(this.holdStep(o));   // helping: wait for the truck (or drum) before scooping
    steps.push(this.poseStep(L.G, 0.6));
    let tries = 0;
    const aim = { k: 'call', fn() {
      // where the lip really is now: a wheeled machine can roll up at a slight angle or a little long or short
      const p = this.root.position, [fx, fz] = this.fwd();
      const lip = this.local(0, lipG);
      let vx = o.x - lip.x, vz = o.z - lip.z;
      const vl = Math.hypot(vx, vz);
      const fwdD = vx * fx + vz * fz, side = Math.abs(vx * fz - vz * fx);
      if ((side > 0.35 || fwdD < -0.1 || fwdD > pre + 0.6) && tries < 2) {
        // not lined up on the spot: come round again rather than scoop somewhere else
        tries++;
        this.steps.unshift(this.poseStep(L.C, 0.3), ...this.approachFront(o, lipG + pre), this.poseStep(L.G, 0.5), aim);
        return;
      }
      const ux = vl < 0.05 ? fx : vx / vl, uz = vl < 0.05 ? fz : vz / vl;
      const go = runLen - pre;
      const [x, z] = this.clampXZ(p.x + vx + ux * go, p.z + vz + uz * go);
      this.steps.unshift({ k: 'drive', x, z, work: true, tool: this.scoopTool, speed: L.digSpeed, tol: 0.08, spot: o });
    } };
    steps.push(aim);
    steps.push(this.poseStep(L.C, 0.7));
    steps.push(this.straight(-L.back));
    steps.push({ k: 'call', fn() { this.planDump(o); } });
    return steps;
  }
  planArea(poly) { return this.planSpotsWithDump(poly, this.spec.L.width * 0.8, 12); }

  scoopTool(dt, v, s) {
    const L = this.spec.L;
    if (v <= 1e-4) return 0.7;
    const lz = this.lipLocal(L.G[0], L.G[1])[0];
    if (s.spot && !s.reached) {
      // roll the open bucket up to the tapped spot before biting, so the load comes from there and not from short of it
      const c = this.local(0, lz);
      const dd = Math.hypot(c.x - s.spot.x, c.z - s.spot.z);
      const passing = s.best !== undefined && s.best < 0.8 && dd > s.best + 0.03;
      s.best = Math.min(s.best ?? 9, dd);
      if (dd > 0.3 && !passing) { this.work = 0.5; return 0.7; }
      s.reached = true;
    }
    if (s.base === undefined) {
      const c = this.local(0, lz); s.base = this.ground(c.x, c.z);
      // a painted stroke: dig a level floor, L.depth under the ground height where the stroke began (high spots give
      // more, a spot already that low gives nothing), never more than a few bites deep in one scoop
      const T = this.target;
      s.cut = Math.max(0.02, T && T.base !== undefined && !T.fill ? Math.max(T.base - L.depth, s.base - L.depth * 2.5) : s.base - L.depth);
    }
    const cutY = s.cut;
    let got = 0, mw = 0, gk = 0, km = 0;
    const mo = this.mo;
    for (let i = 0; i < 3; i++) {
      const c = this.local((i - 1) * L.width / 3, lz - 0.12);
      if (!this.sand.inside(c.x, c.z, 0.3)) continue;
      const g = this.sand.cutBelow(c.x, c.z, L.width / 4.5, cutY, this.capacity - this.load - got, mo);
      got += g; mw += g * mo.v;
      if (g > gk) { gk = g; km = mo.mat; }
    }
    if (got > 0) {
      this.loadMoist = (this.loadMoist * this.load + mw) / (this.load + got);
      loadKind(this, km, got);
      this.load += got;
      if (Math.random() < 0.5) { const c = this.local((Math.random() - 0.5) * L.width, lz); _w.set(c.x, this.ground(c.x, c.z) + 0.05, c.z); this.particles.spray(_w, 2, km); }
    }
    this.work = clamp(0.4 + got / (dt * 60), 0.4, 1);
    if (this.load >= this.capacity - 0.5) s.done = true;
    return 1;
  }

  sideDump(o) {
    const p = this.root.position;
    let ux = o.x - p.x, uz = o.z - p.z;
    const d = Math.hypot(ux, uz) || 1; ux /= d; uz /= d;
    let best = null, bs = Infinity;
    for (const off of [3.2, 4.4]) for (const sd of [1, -1]) {
      const x = o.x - uz * sd * off - ux * 1.0, z = o.z + ux * sd * off - uz * 1.0;
      let sc = Math.abs(x) < LIM - 1 && Math.abs(z) < LIM - 1 ? this.ground(x, z) + off * 0.05 : 99;
      if (this.keepClear && pointInPolygon(x, z, this.keepClear)) sc += 50;
      for (const q of this.orders) if (Math.hypot(q.x - x, q.z - z) < 1.6) sc += 20;
      if (sc < bs) { bs = sc; best = { x, z }; }
    }
    return best;
  }

  planDump(o) {
    const L = this.spec.L;
    if (this.load < 0.5) return;                     // nothing in the bucket (the spot was already dug out)
    // the machine it is helping first; any hauler close by for a loader (or a skid steer with a truck on its team)
    const mate = this.helping && this.helping.canReceive && this.helping.canReceive() ? this.helping : null;
    // (a Fill order from the job ring, o.fill, always tips at its o.dumpAt, never into a truck)
    const truck = mate || (!o.fill && (L.truck || this.haulMate) ? this.findHauler(12, 4) : null);
    const steps = [];
    if (truck) {
      const B = truck.bedWorld();
      let nx = Math.cos(truck.heading), nz = -Math.sin(truck.heading);
      const p = this.root.position;
      if ((p.x - B.x) * nx + (p.z - B.z) * nz < 0) { nx = -nx; nz = -nz; }
      // stand right up against the truck's side with the bucket raised over it: its body touches, never overlaps
      // (contact.js), and the raised bucket reaches over the side into the bed
      const reach = Math.max(L.dumpReach, standOff(this, truck, B.x, B.z, nx, nz) + 0.05);
      const [ax, az] = this.clampXZ(B.x + nx * (reach + 2.4), B.z + nz * (reach + 2.4));
      const cx = B.x + nx * reach, cz = B.z + nz * reach;
      steps.push({ k: 'call', fn() { this.dockWith = truck; } });
      steps.push({ k: 'drive', x: ax, z: az, tol: 0.5 });
      // only nose in from the lined-up spot; if that leg was cut short, line up again (twice at most), else tip on the ground
      let tries = 0;
      const nose = { k: 'call', fn() {
        const p = this.root.position;
        const [blx, blz] = this.toLocal(B.x, B.z);
        const lined = Math.hypot(p.x - ax, p.z - az) < 1.3 || (blz > 1.5 && Math.abs(blx) < blz * 0.35);
        if (lined && truck.canReceive()) {
          // bucket up first, then creep in until it touches the side (touch: stopping against it counts as there)
          this.steps.unshift(this.poseStep(L.H, 1.1), { k: 'drive', x: cx, z: cz, tol: 0.22, speed: 0.9, touch: true }, this.dumpStep(truck));
        } else if (tries++ < 2 && truck.canReceive()) {
          this.steps.unshift({ k: 'drive', x: ax, z: az, tol: 0.5 }, nose);
        } else {
          this.dockWith = null;
          const D = this.sideDump(o) || { x: o.x + 3, z: o.z };
          this.steps.unshift(...this.approachFront(D, this.lipLocal(L.M[0], L.dumpTilt)[0]), this.poseStep(L.M, 0.8), this.dumpStep(null));
        }
      } };
      steps.push(nose);
      // back away with the bucket still up (lowered against the truck it would sweep into the side), then lower it
      steps.push(this.straight(-2.6));
      steps.push(this.poseStep(L.C, 0.8));
      steps.push({ k: 'call', fn() { this.dockWith = null; } });
    } else {
      const D = o.dumpAt || this.sideDump(o) || { x: o.x + 3, z: o.z };
      const reach = this.lipLocal(L.M[0], L.dumpTilt)[0];
      steps.push(...this.approachFront(D, reach));
      steps.push(this.poseStep(L.M, 0.8));
      steps.push(this.dumpStep(null));
      steps.push(this.poseStep(L.C, 0.7));
      steps.push(this.straight(-1.2));
    }
    this.steps.unshift(...steps);
  }

  dumpStep(truck) {
    const L = this.spec.L;
    return { k: 'anim', dur: 1.4, fn(k, dt, s) {
      if (s.from === undefined) s.from = this.tilt;
      this.tilt = lerp(s.from, L.dumpTilt, ease(k / 0.45));
      this.work = 0.5;
      if (k > 0.3 && this.load > 0) {
        const out = Math.min(this.load, this.capacity * dt / (s.dur * 0.55));
        const [lz, ly] = this.lipLocal(this.armA, this.tilt);
        const P = this.local(0, lz - 0.1);
        const px = P.x, pz = P.z;
        let left = out;
        if (truck) {
          const B = truck.bedWorld();
          if (Math.hypot(B.x - px, B.z - pz) < 1.9 && truck.tilt < 0.05) left -= truck.receive(out, this.loadMoist, this.loadMat);
        }
        if (left > 1e-6) this.sand.addMound(clamp(px, -LIM - 1, LIM + 1), clamp(pz, -LIM - 1, LIM + 1), L.width * 0.3, left, this.loadMoist, this.loadMat);
        this.load = Math.max(0, this.load - out);
        _w.set(px, this.root.position.y + ly, pz);
        this.particles.pour(_w, truck ? _w.y - 0.6 : this.ground(px, pz), 4, this.loadMoist, this.loadMat);
        if (this.voice && Math.random() < dt * 2) this.voice.rev();
      }
      return 0.6;
    } };
  }

  dropLoad() {
    if (this.load <= 0) return;
    const [lz] = this.lipLocal(this.armA, this.tilt);
    const P = this.local(0, lz);
    this.sand.addMound(clamp(P.x, -LIM - 1, LIM + 1), clamp(P.z, -LIM - 1, LIM + 1), this.spec.L.width * 0.3, this.load, this.loadMoist, this.loadMat);
    this.load = 0;
  }
  onJobDone() { this.dockWith = null; }
  onSleep() { this.dockWith = null; }
  onStop() { this.dockWith = null; this.steps.push(this.poseStep(this.spec.L.C, 0.6)); }

  applyArms() {
    this.arms.rotation.x = -this.armA;
    this.bucket.rotation.x = this.armA - this.tilt;
    const f = this.load / this.capacity;
    this.loadMesh.visible = f > 0.02;
    if (this.loadMesh.visible) {
      this.loadMesh.material = loadLook(this.loadMat);
      const w = this.loadMesh.userData.w, s = this.spec.L.blob;
      this.loadMesh.scale.set(w * (0.3 + 0.12 * f), s * (0.12 + 0.22 * f), s * (0.3 + 0.12 * f));
    }
    this.applyRams();
  }
  applyRams() {}
}

