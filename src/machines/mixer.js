import * as THREE from 'three';
import { GROUND } from '../sim.js';
import { toon, addOutlineNormals, outlineMaterial } from '../toon.js';
import * as D from '../detail.js';
import * as FD from '../fleetdetail.js';
import { BUCKETERS, YIELD, recruit, greet, helpOrder, letGo, areasOf, sourceSpot } from '../team.js';
import { TRUCK_COMMON, TruckBase, truckChassis, truckWheels } from './truckbase.js';
import { BL, CB, CH, DK, GR, OR, ST, TAU, WH, Y, box, clamp, cyl, ease, ladder, lampMarker, tailMarkers, lerp, loadKind, marker, mat, pin, rails, rbox, rod, torus, HEFT } from './kit.js';
import { LIM, _v } from './machine.js';

// ------------------------------------------------------------------ cement mixer
export const MIX_CAP = 120;
const MIXER = {
  ...TRUCK_COMMON, kind: 'mixer', label: 'Cement Mixer', action: 'pour', speed: 1.9, capacity: MIX_CAP, helps: false,
  halfSize: { x: 1.14, y: 2.6, z: 2.77 }, boxOffset: { x: 0, y: 0, z: -0.39 },
  voice: { pitch: 0.9, gain: 0.45, kind: 'diesel' },
  bed: [0, 2.3, -2.05],
};
// What the drum pours, picked on the job ring (jobring.js). 'cement' is the drum's own mix poured fully wet, as it
// always was (the default; a build job's pour is always this). sand, soil, gravel and clay pour the drum's load as that
// kind of ground (the same volume, damp), stacking on top of whatever is there. water pours water from the truck's own
// tank (the one added from nowhere, as the water truck's is) and leaves the drum's load as it is.
// col: the band round the drum and the heap in its hopper for that pour (null: the plain drum)
export const MIX_POURS = {
  cement: { mat: -1, moist: 1, col: null },
  sand: { mat: 0, moist: 0.45, col: GROUND[0].gcol[0] },
  soil: { mat: 1, moist: 0.45, col: GROUND[1].gcol[0] },
  gravel: { mat: 2, moist: 0.3, col: GROUND[2].gcol[0] },
  clay: { mat: 3, moist: 0.45, col: GROUND[3].gcol[0] },
  rock: { mat: 6, moist: 0.1, col: GROUND[6].gcol[0] },   // coarse rubble, nearly dry
  water: { water: true, col: '#4b9fe0' },
};
const MIX_WATER = 6;   // water poured per second
// The chute: a trough on a pivot under the drum's mouth, and two telescoping sections inside it that slide out when
// the pour is far, up to 2.5 times the folded length (base + 2 ext = 2.37). It tips down while it pours.
const CHUTE = { y: 1.65, z: -2.2, base: 0.95, ext: 0.71, x1: -0.2, tilt: 0.32, swing: 1.05, drop: -0.12, lip: 0.12 };
// how far from the pivot (on the ground) the pour lands for an extension e (0 folded .. 1 all the way out)
const chuteReach = (e) => (CHUTE.base + 2 * CHUTE.ext * e) * Math.cos(CHUTE.tilt) - CHUTE.drop * Math.sin(CHUTE.tilt) + CHUTE.lip;
const REACH0 = chuteReach(0), REACH1 = chuteReach(1);
let MIXLOOK = null;   // shared: the band and hopper heap geometry, their outlines, and a toon colour per pour
function mixLook(kind) {
  if (!MIXLOOK) {
    const belt = new THREE.CylinderGeometry(0.785, 0.785, 0.55, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.16);
    const heap = new THREE.SphereGeometry(0.3, 14, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.42, 1).translate(0, 2.38, -2.08);
    MIXLOOK = { belt, heap, beltOl: addOutlineNormals(belt.clone()), heapOl: addOutlineNormals(heap.clone()), mats: {} };
  }
  if (kind && !MIXLOOK.mats[kind]) MIXLOOK.mats[kind] = toon(MIX_POURS[kind].col);
  return MIXLOOK;
}
export class MixerTruck extends TruckBase {
  static SPEC = MIXER;
  constructor(o) {
    super(o, MIXER);
    this.drumSpeed = 0;
    this.chuteT = 0; this.chuteX = 0; this.chuteYaw = 0;   // chute: tipped down (0..1), slid out (0..1), swung (radians)
    this.aimX = 0; this.aimYaw = 0;
    this._tip = new THREE.Vector3(); this._piv = new THREE.Vector3(); this.pourAt = new THREE.Vector3();
    this.setPour('cement');
  }
  onStop() { this.foldChute(false); }
  // slide the chute in, swing it straight and tip it back up (next: as the very next step, else after the others)
  foldChute(next) {
    const c0 = this.chuteT, x0 = this.chuteX, y0 = this.chuteYaw;
    if (c0 < 0.01 && x0 < 0.01 && Math.abs(y0) < 0.01) return;
    const st = { k: 'anim', dur: 0.4 + 0.5 * x0 + 0.3, fn(k) {
      this.chuteX = x0 * (1 - ease(k * 1.6)); const e = 1 - ease(k * 1.6 - 0.6);   // slide in, then fold
      this.chuteT = c0 * e; this.chuteYaw = y0 * e; return 0.5;
    } };
    if (next) this.steps.unshift(st); else this.steps.push(st);
  }

  // what the drum pours from now on (MIX_POURS; the job ring sets it): its band and hopper heap take that colour
  setPour(kind) {
    if (!MIX_POURS[kind]) kind = 'cement';
    this.pourKind = kind;
    this.showPour(kind);
  }
  showPour(kind) {
    const on = MIX_POURS[kind].col != null;
    for (const m of this.looks) m.visible = on;
    if (on) this.looks[0].material = this.looks[1].material = mixLook(kind).mats[kind];
  }

  static buildTemplate() {
    const root = new THREE.Group();
    const b = new CB();
    const c = truckChassis(b, WH);
    FD.truck(b, 8);
    b.add(rbox(0.36, 0.6, 0.24, 0.05), Y, 0, 1.15, 0.62);                          // front pedestal
    for (const sx of [-1, 1]) {
      b.add(box(0.12, 1.0, 0.12), Y, sx * 0.5, 1.15, -1.75);                       // rear pedestal
      b.add(box(0.42, 0.05, 1.3), DK, sx * 0.88, 0.94, -1.12);                     // rear fenders
      b.add(pin(0.08, 0.14), DK, sx * 0.42, 1.62, -1.75);                          // support rollers
    }
    b.add(box(1.1, 0.1, 0.12), Y, 0, 1.62, -1.75);
    b.add(cyl(0.44, 0.42, 14, 0.16), Y, 0, 2.15, -2.08);                            // hopper
    b.add(cyl(0.45, 0.05, 14), DK, 0, 2.37, -2.08, 0, 0, 0, false);
    b.add(rod(0.22, 0.75, 12), WH, 0.6, 1.25, 0.72);                               // water tank
    b.add(rod(0.23, 0.04, 12), BL, 0.6, 1.25, 0.72, 0, 0, 0, false);
    ladder(b, 0.62, 0.45, 2.1, -2.22);
    rails(b, [[0.5, 2.1, -2.22], [0.55, 2.45, -2.05], [0.5, 2.5, -1.7]], 0.02, DK);
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1); tailMarkers(root, c.tail);
    truckWheels(root);
    // the drum, tilted up toward the back, with a two-colour spiral
    const drum = new THREE.Group(); drum.name = 'drum';
    drum.position.set(0, 1.62, -0.75);
    drum.rotation.x = 0.18;
    const spin = new THREE.Group(); spin.name = 'drumSpin';
    drum.add(spin);
    const prof = [[0.0, 1.28], [0.36, 1.22], [0.63, 0.96], [0.76, 0.45], [0.74, -0.1], [0.6, -0.65], [0.42, -1.05], [0.3, -1.26], [0.26, -1.28]]
      .map(([r, y]) => new THREE.Vector2(r, y)).reverse();
    const dg = new THREE.LatheGeometry(prof, 28);
    const pa = dg.attributes.position, col = new Float32Array(pa.count * 3);
    const cA = new THREE.Color(OR), cB = new THREE.Color(WH);
    for (let i = 0; i < pa.count; i++) {
      const ang = Math.atan2(pa.getZ(i), pa.getX(i)), ax = pa.getY(i);
      const band = ((ang / TAU) * 2 + ax * 0.8 + 10) % 1;
      const cc = band < 0.42 ? cA : cB;
      col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
    }
    dg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    dg.rotateX(Math.PI / 2);
    const dr = new CB();
    dr.add(dg, 'vertex');
    dr.add(torus(0.62, 0.035, 24, 5), DK, 0, 0, -0.95, 0, 0, 0, false);              // roller track
    for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; dr.add(box(0.05, 0.05, 0.5), DK, Math.cos(a) * 0.74, Math.sin(a) * 0.74, 0.15, 0, 0, a, false); }
    FD.mixerDrum(dr);
    dr.build(spin);
    root.add(drum);
    // the chute
    const chute = new THREE.Group(); chute.name = 'chute';
    chute.position.set(0, 1.65, -2.2);
    const ch = new CB();
    ch.add(new THREE.CylinderGeometry(0.17, 0.17, 0.95, 10, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI), GR, 0, 0, -0.47);
    ch.add(box(0.36, 0.03, 0.95), DK, 0, -0.17, -0.47, 0, 0, 0, false);
    ch.add(pin(0.05, 0.4), ST);
    ch.add(box(0.26, 0.02, 0.93), ST, 0, -0.09, -0.47, 0, 0, 0, false);              // the trough's light floor (seen from above)
    FD.mixerChute(ch);
    ch.build(chute);
    // two telescoping sections, nested inside the trough; each slides out by CHUTE.ext (see applyChute)
    let host = chute;
    for (const [nm, r, z, fy, fw] of [['chuteX1', 0.15, CHUTE.x1, -0.085, 0.22], ['chuteX2', 0.13, 0, -0.08, 0.18]]) {
      const g = new THREE.Group(); g.name = nm;
      g.position.set(0, -0.015, z);
      const c = new CB();
      c.add(new THREE.CylinderGeometry(r, r, 0.75, 10, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI), ST, 0, 0, -0.375);
      c.add(box(r * 2 + 0.03, 0.04, 0.06), Y, 0, -r + 0.005, -0.72, 0, 0, 0, false);   // a yellow lip on each end
      c.add(box(fw, 0.02, 0.73), CH, 0, fy, -0.375, 0, 0, 0, false);                     // its light floor
      c.build(g);
      host.add(g);
      host = g;
    }
    root.add(chute);
    return root;
  }

  rigMore() {
    this.drumSpin = this.part('drumSpin'); this.chute = this.part('chute');
    this.chute.rotation.order = 'YXZ';   // tip down first, then swing: the swing is the chute's heading on the ground
    this.chuteX1 = this.part('chuteX1'); this.chuteX2 = this.part('chuteX2');
    // the pour's colour: a band round the drum and a heap in the hopper (hidden for the plain cement mix)
    const L = mixLook();
    const belt = new THREE.Mesh(L.belt), heap = new THREE.Mesh(L.heap);
    const bo = new THREE.Mesh(L.beltOl, outlineMaterial(0.02)), ho = new THREE.Mesh(L.heapOl, outlineMaterial(0.02));
    belt.castShadow = heap.castShadow = false; bo.renderOrder = ho.renderOrder = -1;
    this.drumSpin.add(belt, bo); this.model.add(heap, ho);
    this.looks = [belt, heap, bo, ho];
    for (const m of this.looks) m.visible = false;
  }
  // the chute's pose from chuteT, chuteX, chuteYaw (cheap: called every frame it runs)
  applyChute() {
    const c = this.chute, e = this.chuteX * CHUTE.ext;
    c.rotation.x = -this.chuteT * CHUTE.tilt;
    c.rotation.y = this.chuteYaw;
    this.chuteX1.position.z = CHUTE.x1 - e;
    this.chuteX2.position.z = -e;
  }
  // where the chute's tip is in the world (this._tip), and where what falls off it lands (this.pourAt, on the ground)
  tipWorld() {
    this.applyChute();
    const c = this.chute;
    c.updateWorldMatrix(true, false);
    const T = this._tip.set(0, CHUTE.drop, -(CHUTE.base + 2 * CHUTE.ext * this.chuteX)).applyMatrix4(c.matrixWorld);
    const P = this._piv.set(0, 0, 0).applyMatrix4(c.matrixWorld);
    let dx = T.x - P.x, dz = T.z - P.z;
    const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const x = T.x + dx * CHUTE.lip, z = T.z + dz * CHUTE.lip;
    this.pourAt.set(x, this.sand.inside(x, z) ? this.ground(x, z) : 0, z);
    return T;
  }
  // swing and slide the chute so the pour lands on o (as near as it reaches): sets aimYaw and aimX
  aimAt(o) {
    const [tx, tz] = this.toLocal(o.x, o.z);
    const dx = tx, dz = tz - CHUTE.z;
    this.aimYaw = clamp(Math.atan2(-dx, -dz), -CHUTE.swing, CHUTE.swing);
    const D = Math.hypot(dx, dz);
    this.aimX = clamp((D - REACH0) / (REACH1 - REACH0), 0, 1);
  }
  // o is behind the truck where the chute can reach it from here (no need to drive)
  inReach(o) {
    const [tx, tz] = this.toLocal(o.x, o.z);
    const dx = tx, dz = tz - CHUTE.z, D = Math.hypot(dx, dz);
    return dz < -0.6 && D > REACH0 - 0.15 && D < REACH1 - 0.1 && Math.abs(Math.atan2(-dx, -dz)) < CHUTE.swing * 0.85;
  }
  // near enough behind for the chute to pour on o (a little short is fine)
  canAim(o) {
    const [tx, tz] = this.toLocal(o.x, o.z);
    const dx = tx, dz = tz - CHUTE.z;
    return dz < -0.3 && Math.hypot(dx, dz) < REACH1 + 0.6 && Math.abs(Math.atan2(-dx, -dz)) < CHUTE.swing + 0.2;
  }
  // how far behind the truck's middle to stand: the folded chute's reach, or well out when that spot is no good (another
  // machine there, off the sand, water) so the long chute reaches over
  standOff(o) {
    const near = -CHUTE.z + REACH0, far = -CHUTE.z + REACH0 + (REACH1 - REACH0) * 0.8;
    const [fx, fz] = this.fwd(), x = o.x + fx * near, z = o.z + fz * near;
    const [cx, cz] = this.clampXZ(x, z);
    const S = this.sand, [ci, cj] = S.toCell(o.x, o.z), i = Math.round(ci), j = Math.round(cj);
    const wet = i >= 0 && j >= 0 && i < S.n && j < S.n && S.w[S.idx(i, j)] > 0.04;
    return Math.hypot(cx - x, cz - z) > 0.3 || this.crowd(x, z) > 0.2 || wet ? far : near;
  }

  // ---------- teamwork: an empty drum calls a free wheel loader or skid steer to top it up ----------
  command(world) { if (!this.parked && this.pourKind !== 'water') this.wantFill(); const ok = super.command(world); this.tagPours(); return ok; }
  workArea(a) { if (!this.parked && this.pourKind !== 'water') this.wantFill(); const ok = super.workArea(a); this.tagPours(); return ok; }
  // each order keeps the pour it was given (pick soil, tap, pick clay, tap: soil there, then clay there)
  tagPours() { for (const o of this.orders) if (o.pour === undefined) o.pour = this.pourKind; }
  wantFill() {
    if (this.job || this.load >= this.capacity * 0.35) return;
    const p = this.root.position, h = recruit(this.fleet, p.x, p.z, BUCKETERS);
    if (!h) return;
    this.job = { kind: 'fill', mate: h, src: null };
    h.helping = this;
    greet(this.fleet, this, h);
  }
  canReceive() { return super.canReceive() || (!!this.waitFill && !this.parked && this.load < this.capacity - 1); }
  readyForLoad(h) { return !!this.waitFill && !!this.job && this.job.mate === h && this.load < this.capacity - 1; }
  endJob() { const j = this.job; this.job = null; this.waitFill = false; if (j && j.mate && j.mate.helping === this) letGo(j.mate); }
  cancelOrders() { this.endJob(); super.cancelOrders(); }
  update(dt, time) { if (this.job) this.teamTick(Math.min(dt, 0.05)); return super.update(dt, time); }
  teamTick(dt) {
    this.teamT = (this.teamT || 0) - dt;
    if (this.teamT > 0) return;
    this.teamT = 0.25;
    const j = this.job, h = j.mate;
    if (this.parked || this.state === 'asleep' || this.state === 'sleeping' || !h || h.helping !== this) { this.endJob(); return; }
    h.idle = 0;
    if (!this.waitFill) { if (this.state === 'ready' && !this.orders.length) this.endJob(); return; }
    const pending = h.orders.some((o) => o.help === this) || !!(h.target && h.target.help === this);
    if (pending || h.state === 'waking') return;
    const p = this.root.position, avoid = areasOf(this.fleet);
    let s = j.src ? sourceSpot(this.sand, this.fleet, j.src.x, j.src.z, { r1: 2, step: 0.75, avoid, keep: [h], from: j.src }) : null;
    if (!s) s = sourceSpot(this.sand, this.fleet, p.x, p.z, { r0: 4.5, r1: 8, step: 1, avoid, keep: [h] });
    if (s) { j.src = s; helpOrder(h, s.x, s.z, this); }
  }

  // a drum load taken evenly and very thinly from a wide disc of sand around the truck (mass-conserving)
  selfLoad(vol, R = 3.4) {
    const p = this.root.position, mo = this.mo;
    const pts = [];
    for (let x = -R; x <= R; x += 0.5) for (let z = -R; z <= R; z += 0.5) if (x * x + z * z <= R * R && this.sand.inside(p.x + x, p.z + z, 0.5)) pts.push([p.x + x, p.z + z]);
    if (!pts.length) return 0;
    let got = 0, mw = 0;
    const kv = [0, 0, 0, 0];   // how much of each kind of ground went in
    for (let pass = 0; pass < 3 && got < vol - 0.01; pass++) {
      const per = (vol - got) / pts.length;
      for (const [x, z] of pts) {
        const g = this.sand.cutBelow(x, z, 0.3, Math.max(0.03, this.ground(x, z) - 0.06), per, mo);
        got += g; mw += g * mo.v; kv[mo.mat] += g;
      }
    }
    this.loadMoist = (this.loadMoist * this.load + mw) / Math.max(1e-6, this.load + got);
    if (got > 0) loadKind(this, kv.indexOf(Math.max(...kv)), got);
    this.load += got;
    return got;
  }

  plan(o) {
    const steps = [];
    const kind = o.build ? 'cement' : MIX_POURS[o.pour] ? o.pour : this.pourKind, P = MIX_POURS[kind];
    this.showPour(kind);   // the drum shows what this order pours (back to the latest pick once it is poured)
    const mix = { k: 'anim', dur: 3.0, fn(k, dt) { this.drumSpeed = 3; this.selfLoad(MIX_CAP * 0.7 * dt / 3.0); this.work = 0.8; return 0.85; } };
    if (P.water) { if (this.job) this.endJob(); }
    else if (this.load < MIX_CAP * 0.35 && this.job && this.job.mate) {
      // a friend with a bucket is coming to fill the drum: wait here for it (and mix a drum after all if it can't)
      steps.push({ k: 'anim', dur: 60, fn(k, dt, s) {
        this.waitFill = true; this.drumSpeed = 1.5; this.work = 0.2; this.idle = 0;
        const j = this.job, h = j && j.mate;
        const want = h ? Math.min(MIX_CAP * 0.6, (YIELD[h.kind] || 40) * 2.5) : 0;
        if (!h || this.load >= want) s.t = s.dur;
        if (s.t >= s.dur) { this.waitFill = false; this.endJob(); if (this.load < 8) this.steps.splice(1, 0, mix); }
        return 0.35;
      } });
    } else if (this.load < 8) steps.push(mix);
    // already standing where the chute reaches it: pour from here (the long chute slides out); else back up to it
    if (!this.inReach(o)) {
      steps.push(...this.approachRear(o, this.standOff(o), { must: false }));
      // could not get all the way there (something parked in the way): pour if the long chute still reaches, else drop it
      steps.push({ k: 'call', fn() { if (!this.canAim(o)) { this.steps.length = 0; this.v = 0; } } });
    }
    steps.push({ k: 'anim', dur: 0.9, fn(k, dt, s) {
      if (!s.aim) { s.aim = true; this.aimAt(o); s.c0 = this.chuteT; s.x0 = this.chuteX; s.y0 = this.chuteYaw; }
      const e = ease(k);
      this.chuteT = lerp(s.c0, 1, e); this.chuteYaw = lerp(s.y0, this.aimYaw, e);
      this.chuteX = lerp(s.x0, this.aimX, ease(k * 1.25 - 0.25));   // tip down, then slide out
      return 0.5;
    } });
    steps.push({ k: 'anim', dur: 4.0, fn(k, dt, s) {
      // an area shares the drum out over its spots
      if (s.keep === undefined) s.keep = o.area ? this.load * (1 - 1 / (1 + this.orders.filter((q) => q.area).length)) : 0;
      this.pourOut(dt, k, s.keep, P); this.work = 0.8; return 0.8;
    } });
    steps.push({ k: 'call', fn() { this.foldChute(true); this.showPour(this.pourKind); } });
    steps.push(this.straight(1.6));
    return steps;
  }
  // pour a little (P: the MIX_POURS entry) from the chute's tip; the chute sways a little round its aim to spread it
  pourOut(dt, k, keep, P) {
    this.drumSpeed = -2.5;
    this.chuteT = 1; this.chuteX = this.aimX;
    this.chuteYaw = this.aimYaw + Math.sin(this.t * 1.3) * 0.12;
    const T = this.tipWorld(), A = this.pourAt;
    const x = clamp(A.x, -LIM - 1, LIM + 1), z = clamp(A.z, -LIM - 1, LIM + 1);
    if (P.water) {
      if (this.sand.inside(x, z, 0.3)) this.sand.addWater(x, z, 0.55, MIX_WATER * dt);
      const h = this.heading + this.chuteYaw;
      if (Math.random() < 0.8) { _v.set(-Math.sin(h) * 0.6, -0.6, -Math.cos(h) * 0.6); this.particles.water(T, _v, 1); }
      if (Math.random() < dt * 5) this.particles.splash({ x, z }, 3);
      return;
    }
    const avail = this.load - keep;
    if (avail <= 1e-6) return;
    const out = k > 0.95 ? avail : Math.min(avail, avail * dt / Math.max(0.2, 4.0 * (1 - k)) + MIX_CAP * dt / 8);
    const mat = P.mat >= 0 ? P.mat : this.loadMat;
    this.sand.addMound(x, z, 0.6, out, P.moist, mat);
    this.load = Math.max(0, this.load - out);
    this.particles.pour(T, A.y, 4, P.moist, mat);
  }
  dropLoad() {}
  animateMore(dt) {
    const running = this.state !== 'asleep' && this.state !== 'sleeping';
    const want = running ? (this.state === 'working' ? this.drumSpeed : 1.2) : 0;
    this.drumV = lerp(this.drumV || 0, want, Math.min(1, dt * 1.5));
    if (Math.abs(this.drumV) > 0.001) this.drumSpin.rotation.z += this.drumV * dt;
    this.applyChute();
    if (this.state !== 'working') this.drumSpeed = 1.2;
  }
}

// ------------------------------------------------------------------ recipe
// What this machine is, in one place: its spec (size, speed, how much it holds), its weight and springs (HEFT), and
// the shared actions it does (actions.js). check.mjs builds every recipe before each push.
export const RECIPE = { cls: MixerTruck, spec: MIXER, heft: HEFT.mixer, actions: ['drive', 'survey', 'haul', 'dump'] };
