import * as THREE from 'three';
import * as D from '../detail.js';
import * as FD from '../fleetdetail.js';
import { alongStroke } from '../region.js';
import { LIM, Machine, _w } from './machine.js';
import { BK, CB, DK, LR, Ram, ST, Y, YD, axle, box, cab, clamp, cyl, ease, gridInside, lamp, lampMarker, lerp, lerpAngle, loadKind, loadLook, marker, mats, pin, pointInPolygon, precleaner, profile, rbox, stack, steerWheel, tube, HEFT } from './kit.js';
import { loaderBucket } from './loaderbase.js';

// ======================================================================================================================
//                                                    Backhoe loader
// ======================================================================================================================
const BH = { SW: [0, 0.92, -1.62], P0z: 0.2, P0y: 0.15, L1: 1.6, L2: 1.2 };
const BH_TEETH = new THREE.Vector3(0, -0.09, 0.6), BH_CUT = new THREE.Vector3(0, -0.03, 0.34);
const BACKHOE = {
  kind: 'backhoe', label: 'Backhoe', action: 'dig', steer: 'wheel', speed: 1.6, turnR: 2.7, capacity: 14, pivot: -0.65,
  radius: 2.45, halfSize: { x: 1.25, y: 3.0, z: 2.73 }, boxOffset: { x: 0, y: 0, z: -0.27 },
  discs: [[0.65, 1.0], [-0.75, 1.1]], foot: { l: 0.85, w: 0.8 },
  voice: { pitch: 1.05, gain: 0.45, kind: 'diesel' },
  prints: { pitch: 0.17, at: [[0.78, 0.95], [-0.78, 0.95], [0.82, -0.65], [-0.82, -0.65]], w: 0.3, l: 0.06, a: 0.2 },
  dust: [[0.82, -1.0], [-0.82, -1.0]],
  hits: [[0, 1.0, 0.6], [0, 1.6, -0.35], [0, 1.2, -1.8], [0, 0.6, 1.9]],
};
export class Backhoe extends Machine {
  static SPEC = BACKHOE;
  constructor(o) {
    super(o, BACKHOE);
    this.pose = { swing: 0, ...this.tuck() };
    this.stab = 0; this.front = 0;
    this.applyArm();
  }
  tuck() { return { r: 0.8, y: 1.05, th: 0.6 }; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    b.add(rbox(0.9, 0.4, 2.6, 0.06), Y, 0, 0.72, -0.1);
    b.add(rbox(0.88, 0.55, 0.95, 0.08), Y, 0, 1.06, 0.82);                         // hood
    b.add(box(0.8, 0.04, 0.9), YD, 0, 1.34, 0.82);
    b.add(rbox(0.7, 0.42, 0.06, 0.02), DK, 0, 1.0, 1.29);
    b.addT(box(0.6, 0.34, 0.02), m.grille, 0, 1.0, 1.33);
    for (const sx of [-1, 1]) b.addT(box(0.02, 0.2, 0.5), m.grille, sx * 0.445, 1.08, 0.8);
    const l0 = lamp(b, 0.3, 1.25, 1.27), l1 = lamp(b, -0.3, 1.25, 1.27);
    const ex = stack(b, 0.3, 1.33, 0.58, 0.5);
    precleaner(b, -0.28, 1.33, 0.62);
    b.add(rbox(1.1, 0.2, 1.15, 0.05), Y, 0, 0.9, -0.35);
    const roofY = cab(b, { y: 1.0, z: -0.35, w: 1.05, h: 1.0, d: 1.1, mirror: 2 });
    for (const sx of [-1, 1]) {
      b.add(box(0.42, 0.05, 1.05), Y, sx * 0.82, 1.1, -0.65);                      // rear fenders
      b.add(box(0.42, 0.25, 0.05), Y, sx * 0.82, 0.98, -0.14, 0.45, 0, 0);
      b.add(box(0.36, 0.05, 0.6), DK, sx * 0.78, 0.72, 0.95);                       // front fenders
      b.add(box(0.15, 0.3, 0.3), Y, sx * 0.55, 0.92, -1.35);                       // stabilizer mounts
      b.add(box(0.1, 0.07, 0.03), LR, sx * 0.3, 1.0, -1.58, 0, 0, 0, false);
    }
    b.add(rbox(0.7, 0.5, 0.38, 0.06), Y, 0, 0.86, -1.42);                           // kingpost frame
    b.addT(box(0.62, 0.12, 0.02), m.hazard, 0, 0.7, -1.62);
    b.add(box(0.26, 0.03, 0.16), DK, 0.62, 0.5, 0.0);
    FD.backhoeBody(b);
    // front loader arms with the bucket
    b.build(root);
    marker(root, 'beaconAt', -0.3, roofY, -0.7);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);

    const la = new THREE.Group(); la.name = 'larms';
    la.position.set(0, 1.25, 0.32);
    const a = new CB();
    for (const sx of [-1, 1]) a.add(profile([[-0.1, 0.07], [0.8, 0.1], [1.66, 0.05], [1.66, -0.08], [0.8, -0.06], [-0.1, -0.07]], 0.1), Y, sx * 0.55, 0, 0);
    a.add(pin(0.05, 1.2), Y, 0, 0, 1.2);
    const lb = new THREE.Group(); lb.position.set(0, 0, 1.66); lb.rotation.x = -0.45;
    const lbb = new CB();
    loaderBucket(lbb, 1.8, 0.8, 0);
    lbb.build(lb);
    a.build(la);
    la.add(lb);
    root.add(la);
    for (const sx of [-1, 1]) {
      const g = new THREE.Group(); g.name = sx > 0 ? 'stabL' : 'stabR';
      g.position.set(sx * 0.62, 0.95, -1.35);
      const s = new CB();
      s.add(box(0.12, 0.8, 0.14), Y, 0, -0.4, 0);
      s.add(box(0.3, 0.05, 0.3), DK, 0, -0.83, 0);
      s.add(cyl(0.035, 0.5, 8), ST, -sx * 0.06, -0.3, 0.1, 0, 0, 0, false);
      s.add(pin(0.05, 0.2), ST);
      FD.backhoeStab(s, sx);
      s.build(g, { thickness: 0.016 });
      root.add(g);
    }
    steerWheel(root, 'wFL', 0.78, 0.34, 0.26, 0.95, 1, Y);
    steerWheel(root, 'wFR', -0.78, 0.34, 0.26, 0.95, -1, Y);
    axle(root, 'wR', [0.82, -0.82], 0.52, 0.36, -0.65, Y);

    // the backhoe: swing post, boom, stick and bucket (the swing group faces backward)
    const sw = new THREE.Group(); sw.name = 'swing';
    sw.position.set(...BH.SW);
    const sp = new CB();
    sp.add(rbox(0.32, 0.55, 0.3, 0.05), Y, 0, 0.1, 0.12);
    sp.add(pin(0.06, 0.42), ST, 0, 0.15, 0.2);
    sp.add(pin(0.05, 0.4), ST, 0, -0.12, 0.3);
    sp.add(cyl(0.06, 0.7, 10), ST, 0, 0.1, -0.02, 0, 0, 0, false);
    sp.build(sw);
    const boom = new THREE.Group(); boom.name = 'hboom';
    boom.position.set(0, BH.P0y, BH.P0z);
    const bm = new CB();
    const L1 = BH.L1, L2 = BH.L2;
    bm.add(profile([[-0.15, -0.1], [0.3, 0.16], [0.9, 0.36], [L1 - 0.1, 0.12], [L1 + 0.1, 0.06], [L1 + 0.1, -0.08], [0.9, 0.16], [0.35, -0.02], [-0.15, -0.12]], 0.22), Y);
    bm.add(pin(0.055, 0.32), ST, 0, 0, L1);
    bm.add(pin(0.045, 0.4), ST, 0, 0.42, 0.95);
    for (const hx of [-0.06, 0.06]) bm.add(tube([[hx, 0.12, 0.05], [hx, 0.36, 0.6], [hx, 0.4, 1.05], [hx, 0.2, L1 - 0.1]], 0.02), BK);
    FD.backhoeBoom(bm, L1);
    bm.build(boom);
    const stick = new THREE.Group(); stick.name = 'hstick';
    stick.position.set(0, 0, L1);
    const sk = new CB();
    sk.add(profile([[-0.3, 0.04], [-0.2, 0.2], [0.5, 0.11], [L2 + 0.05, 0.05], [L2 + 0.05, -0.07], [0.5, -0.1], [-0.25, -0.08]], 0.16), Y);
    sk.add(pin(0.045, 0.28), ST, 0, 0, L2);
    sk.add(pin(0.04, 0.26), ST, 0, 0.18, -0.22);
    FD.backhoeStick(sk, L2);
    sk.build(stick);
    const bucket = new THREE.Group(); bucket.name = 'hbucket';
    bucket.position.set(0, 0, L2);
    const bb = new CB();
    const shell = [[-0.05, 0.04], [0.02, 0.19], [0.16, 0.3], [0.32, 0.3], [0.46, 0.2], [0.53, 0.04], [0.56, -0.03]];
    const inner = shell.map(([z, y]) => [0.26 + (z - 0.26) * 0.88, 0.11 + (y - 0.11) * 0.86]).reverse();
    bb.add(profile([...shell, ...inner], 0.5), Y);
    for (const sx of [-1, 1]) bb.add(profile([...shell, [0.56, -0.04], [-0.05, -0.04]], 0.025), YD, sx * 0.26, 0, 0);
    for (let k = 0; k < 4; k++) bb.add(cyl(0.03, 0.1, 6, 0.008).rotateX(Math.PI / 2 + 1.19), ST, -0.18 + k * 0.12, -0.07, 0.58, 0, 0, 0, false);
    bb.add(pin(0.04, 0.3), ST);
    FD.backhoeBucket(bb);
    bb.build(bucket);
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), m.sand);
    blob.name = 'hload'; blob.visible = false; blob.castShadow = true;
    blob.position.set(0, 0.06, 0.27);
    bucket.add(blob);
    stick.add(bucket); boom.add(stick); sw.add(boom); root.add(sw);
    return root;
  }

  rig() {
    this.swing = this.part('swing'); this.hboom = this.part('hboom'); this.hstick = this.part('hstick'); this.hbucket = this.part('hbucket');
    this.hload = this.part('hload');
    this.larms = this.part('larms');
    this.stabs = [this.part('stabL'), this.part('stabR')];
    this.stabFoot = [0.5, 0.5];
    this.wFL = this.part('wFL'); this.wFR = this.part('wFR');
    this.spins = [this.part('wFLSpin'), this.part('wFRSpin')]; this.wR = this.part('wR');
    this.boomRam = new Ram(this.swing, 0.06, 0.6, Y);
    this.stickRam = new Ram(this.hboom, 0.055, 0.55, Y);
    this.bucketRam = new Ram(this.hstick, 0.045, 0.45, Y);
    this.t1 = new THREE.Vector3(); this.t2 = new THREE.Vector3(); this.t3 = new THREE.Vector3();
  }

  solveArm(r, y) {
    const dz = r - BH.P0z, dy = y - BH.P0y, L1 = BH.L1, L2 = BH.L2;
    let D = Math.hypot(dz, dy);
    const Dmin = Math.abs(L1 - L2) + 0.08, Dmax = L1 + L2 - 0.02;
    const k = D < Dmin ? Dmin / (D || 1) : D > Dmax ? Dmax / D : 1;
    const tz = dz * k, ty = dy * k;
    D = Math.hypot(tz, ty);
    const base = Math.atan2(ty, tz);
    const c = clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1);
    const a1 = base + Math.acos(c);
    const s = Math.atan2(ty - L1 * Math.sin(a1), tz - L1 * Math.cos(a1));
    return [a1, s];
  }
  applyArm() {
    const p = this.pose;
    this.swing.rotation.y = Math.PI + p.swing;
    const [a1, s] = this.solveArm(p.r, p.y);
    this.hboom.rotation.x = -a1;
    this.hstick.rotation.x = -(s - a1);
    this.hbucket.rotation.x = -(p.th - s);
    // rams follow their pins
    this.swing.updateMatrixWorld(true);
    const A = this.t1, B = this.t2;
    A.set(0, -0.12, 0.3);
    B.set(0, 0.3, 0.75); this.hboom.localToWorld(B); this.swing.worldToLocal(B);
    this.boomRam.set(A, B);
    A.set(0, 0.42, 0.95);
    B.set(0, 0.18, -0.22); this.hstick.localToWorld(B); this.hboom.worldToLocal(B);
    this.stickRam.set(A, B);
    A.set(0, 0.14, 0.2);
    B.set(0, 0.24, -0.05); this.hbucket.localToWorld(B); this.hstick.worldToLocal(B);
    this.bucketRam.set(A, B);
    this.larms.rotation.x = lerp(0.42, 0.66, this.front);
    // each stabilizer leg reaches for the sand under its own foot: further down into a dip, splayed up onto a bank
    const sf = this.stabFoot || (this.stabFoot = [0.5, 0.5]);
    if (this.stab > 0.01) {
      this.root.updateMatrix();
      const e = this.root.matrix.elements, sand = this.sand;
      for (let k = 0; k < 2; k++) {
        const x = (k ? -1 : 1) * 1.03, z = -1.35;
        const wx = e[0] * x + e[8] * z + e[12], wy = e[1] * x + e[9] * z + e[13], wz = e[2] * x + e[10] * z + e[14];
        const rel = sand.inside(wx, wz) ? sand.heightAt(wx, wz) - wy : 0;
        const want = clamp(0.5 + rel * 1.3, 0.08, 1.05);
        sf[k] += (want - sf[k]) * Math.min(1, (this.dt || 1 / 60) * 6);
      }
    }
    for (let k = 0; k < 2; k++) this.stabs[k].rotation.z = (k ? -1 : 1) * lerp(2.5, sf[k], this.stab);
    this.hload.visible = this.load > 0.4;
    if (this.hload.visible) { this.hload.scale.setScalar(0.6 + 0.5 * this.load / this.capacity); this.hload.material = loadLook(this.loadMat); }
  }

  // target point -> swing angle, radius from the swing axis and height in the swing frame
  polar(x, z) {
    const [lx, lz] = this.toLocal(x, z);
    const tx = lx - BH.SW[0], tz = lz - BH.SW[2];
    return { swing: Math.atan2(-tx, -tz), r: Math.hypot(tx, tz) };
  }
  pivotY() { return this.root.position.y + BH.SW[1]; }
  worldAt(swing, r, out) {
    const a = Math.PI + swing;
    return this.local(BH.SW[0] + Math.sin(a) * r, BH.SW[2] + Math.cos(a) * r, out);
  }

  armStep(dur, target, during) {
    return { k: 'anim', dur, fn(k, dt, s) {
      if (!s.from) { s.from = { ...this.pose }; s.to = target.call(this, s); }
      const e = ease(k), f = s.from, t = s.to, p = this.pose;
      if (t.swing !== undefined) p.swing = lerpAngle(f.swing, t.swing, e);
      if (t.r !== undefined) p.r = lerp(f.r, t.r, e);
      if (t.y !== undefined) p.y = lerp(f.y, t.y, e);
      if (t.th !== undefined) p.th = lerp(f.th, t.th, e);
      this.work = 0.7;
      return (during && during.call(this, k, dt, s)) || 0.6;
    } };
  }

  plan(o) {
    const R = -BH.SW[2] + 1.9;
    const steps = [this.armStep(0.5, () => ({ swing: 0, ...this.tuck() }))];
    steps.push(...this.approachRear(o, R));
    if (o.help) steps.push(this.holdStep(o));   // helping: wait for the truck before digging
    steps.push({ k: 'anim', dur: 1.0, fn(k) { this.stab = ease(k); this.front = ease(k); this.work = 0.6; return 0.6; } });
    steps.push({ k: 'call', fn() {
      const pol = this.polar(o.x, o.z);
      const g = this.ground(o.x, o.z) - this.pivotY();
      // dump side: lower ground, not inside a marked area, not onto waiting spots
      let best = null, bs = Infinity;
      for (const sd of [1, -1]) {
        const sw = pol.swing + sd * 1.45;
        const w = this.worldAt(sw, 2.0, _w);
        let sc = this.sand.inside(w.x, w.z, 0.8) ? this.ground(w.x, w.z) : 99;
        if (this.keepClear && pointInPolygon(w.x, w.z, this.keepClear)) sc += 50;
        for (const q of this.orders) if (Math.hypot(q.x - w.x, q.z - w.z) < 1.2) sc += 20;
        if (sc < bs) { bs = sc; best = sw; }
      }
      const W = this.worldAt(best, 2.0, this.t3);
      let gd = this.ground(W.x, W.z) - this.pivotY(), rd = 2.0, truck = null;
      // a truck on its team standing within reach of the swing gets the sand instead
      const tr = this.helping || this.haulMate;
      if (tr && tr.canReceive && tr.canReceive()) {
        const B = tr.bedWorld(), bp = this.polar(B.x, B.z);
        if (bp.r > 1.0 && bp.r < 4.4) { best = bp.swing; rd = clamp(bp.r, 1.4, 3.0); gd = B.y - this.pivotY() + 0.2; truck = tr; }
      }
      const list = [];
      for (let k = 0; k < 3; k++) list.push(...this.scoop(pol.swing, clamp(pol.r + 0.45 - k * 0.45, 1.3, 2.6), g, best, gd, rd, truck));
      list.push(this.armStep(0.9, () => ({ swing: 0, ...this.tuck() })));
      list.push({ k: 'anim', dur: 0.9, fn(k) { this.stab = 1 - ease(k); this.front = 1 - ease(k); return 0.5; } });
      this.steps.unshift(...list);
    } });
    return steps;
  }

  scoop(sDig, r, g, sDump, gd, rd = 2.0, truck = null) {
    const B = 0.48, depth = 0.4;
    return [
      this.armStep(0.8, () => ({ swing: sDig, r: r + 0.45, y: g + B + 0.6, th: -1.25 })),
      this.armStep(0.45, () => ({ r: r + 0.45, y: g + B - 0.1, th: -1.35 }), function (k) { if (k > 0.9 && !this.bit) { this.bit = true; if (this.voice) this.voice.rev(); } }),
      { k: 'anim', dur: 1.3, fn(k, dt, s) {
        this.bit = false;
        if (!s.from) s.from = { ...this.pose };
        const p = this.pose, f = s.from;
        p.r = lerp(f.r, r - 0.55, k);
        p.y = lerp(f.y, g + 0.45, k) - depth * Math.sin(k * Math.PI);
        p.th = lerp(f.th, -2.55, k);
        this.applyArm();
        this.root.updateMatrixWorld(true);
        let got = 0, mw = 0, gk = 0, km = 0;
        const mo = this.mo;
        for (const q of [BH_TEETH, BH_CUT]) {
          const w = this.hbucket.localToWorld(this.t3.copy(q));
          if (!this.sand.inside(w.x, w.z, 0.3)) continue;
          const c = this.sand.cutBelow(w.x, w.z, 0.3, Math.max(0, w.y), this.capacity - this.load - got, mo);
          got += c; mw += c * mo.v;
          if (c > gk) { gk = c; km = mo.mat; }
        }
        if (got > 0) {
          this.loadMoist = (this.loadMoist * this.load + mw) / (this.load + got);
          loadKind(this, km, got);
          this.load += got;
          if (Math.random() < 0.4) this.particles.spray(this.hbucket.localToWorld(this.t3.copy(BH_TEETH)), 2, km);
        }
        this.work = 1;
        return 1;
      } },
      this.armStep(0.7, () => ({ r: r - 0.2, y: Math.max(g, gd) + B + 1.0, th: -2.6 })),
      this.armStep(1.0, () => ({ swing: sDump, r: rd, y: gd + B + 0.8 })),
      this.armStep(1.0, () => ({ th: -0.4 }), function (k, dt) {
        if (k < 0.3 || this.load <= 0) return 0.5;
        const out = Math.min(this.load, this.capacity * dt / 0.55);
        this.root.updateMatrixWorld(true);
        const w = this.hbucket.localToWorld(this.t3.copy(BH_TEETH));
        let left = out;
        if (truck) { const Bw = truck.bedWorld(); if (Math.hypot(Bw.x - w.x, Bw.z - w.z) < 2.2 && !(truck.tilt > 0.05)) left -= truck.receive(out, this.loadMoist, this.loadMat); }
        if (left > 1e-6) this.sand.addMound(clamp(w.x, -LIM - 1, LIM + 1), clamp(w.z, -LIM - 1, LIM + 1), 0.5, left, this.loadMoist, this.loadMat);
        this.load = Math.max(0, this.load - out);
        this.particles.pour(w, this.ground(w.x, w.z), 3, this.loadMoist, this.loadMat);
        return 0.5;
      }),
    ];
  }

  planArea(poly) { const s = gridInside(poly, 1.7, 6); return this.planStroke ? alongStroke(s, this.planStroke, 1.7) : s; }

  dropLoad() {
    if (this.load <= 0) return;
    this.root.updateMatrixWorld(true);
    const w = this.hbucket.localToWorld(this.t3.copy(BH_TEETH));
    this.sand.addMound(clamp(w.x, -LIM - 1, LIM + 1), clamp(w.z, -LIM - 1, LIM + 1), 0.5, this.load, this.loadMoist, this.loadMat);
    this.load = 0;
  }
  onSleep() { this.stab = 0; this.front = 0; }
  onStop() {
    const s0 = this.stab, f0 = this.front;
    this.steps.push(this.armStep(0.9, () => ({ swing: 0, ...this.tuck() })),
      { k: 'anim', dur: 0.9, fn(k) { this.stab = s0 * (1 - ease(k)); this.front = f0 * (1 - ease(k)); return 0.5; } });
  }

  animate(dt) {
    const st = clamp(Math.atan(1.6 * this.kappa), -0.5, 0.5);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 5);
    this.wFL.rotation.y = this.wFR.rotation.y = this.steerVis;
    this.spins[0].rotation.x = this.spins[1].rotation.x = this.travel / 0.34;
    this.wR.rotation.x = this.travel / 0.52;
    if (this.state === 'sleeping' || this.state === 'waking' || this.state === 'driving' || this.state === 'parking') {
      const t = this.tuck(), p = this.pose, k = Math.min(1, dt * 2);
      p.swing = lerpAngle(p.swing, 0, k); p.r = lerp(p.r, t.r, k); p.y = lerp(p.y, t.y, k); p.th = lerp(p.th, t.th, k);
      if (this.state === 'sleeping') { this.stab = Math.max(0, this.stab - dt); this.front = Math.max(0, this.front - dt); }
    }
    this.applyArm();
  }
}

// ------------------------------------------------------------------ recipe
// What this machine is, in one place: its spec (size, speed, how much it holds), its weight and springs (HEFT), and
// the shared actions it does (actions.js). check.mjs builds every recipe before each push.
export const RECIPE = { cls: Backhoe, spec: BACKHOE, heft: HEFT.backhoe, actions: ['drive', 'survey', 'dig', 'dump'] };
