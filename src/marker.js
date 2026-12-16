// Orange spray-paint marks on the sand, like a real site:
// - an X on every spot the digger has been told to dig and has not reached yet
// - a ring on every spot where a Fill or Dump job (the job ring, jobring.js) will tip its sand
// - painted work areas (paint.js): the patch a finger is spraying, and each machine's area until it is worked
// - (older) an outline and a faint fill around an outlined area
// - a dotted link between two machines for a moment when one calls the other to help
// Everything hugs the sand surface and follows it as the sand moves.
import * as THREE from 'three';
import { PaintLayer } from './paint.js';
import { tickAreas } from './team.js';

const ORANGE = 0xff7a1a;
const MAX_X = 24;
const LIFT = 0.035;

export class Marker {
  constructor(sand) {
    this.sand = sand;
    this.group = new THREE.Group();
    this.group.renderOrder = 2;
    // the X marks: two flat bars each, instanced
    const bar = new THREE.PlaneGeometry(0.62, 0.11).rotateX(-Math.PI / 2);
    this.xMat = new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    this.xs = new THREE.InstancedMesh(bar, this.xMat, MAX_X * 2);
    this.xs.count = 0; this.xs.frustumCulled = false;
    this.group.add(this.xs);
    // drop spots (a Fill or Dump job from the job ring): a painted ring where the sand will be tipped
    this.os = new THREE.InstancedMesh(new THREE.RingGeometry(0.2, 0.31, 24).rotateX(-Math.PI / 2), this.xMat, MAX_X);
    this.os.count = 0; this.os.frustumCulled = false;
    this.group.add(this.os);
    // the outline ribbon and the fill
    this.lineMat = new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    this.fillMat = new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), this.lineMat);
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), this.fillMat);
    this.line.frustumCulled = this.fill.frustumCulled = false;
    this.line.visible = this.fill.visible = false;
    this.group.add(this.fill, this.line);
    this.paint = new PaintLayer(sand);
    this.group.add(this.paint.group);
    this.points = [];      // outline being drawn or kept (world x,z)
    this.closed = false;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.lastFrame = -1;
    this.list = [];        // the waiting orders that get a mark this frame
    this.key = [];         // what the marks showed last: x, z (cm) and ring-or-X for each
  }

  ground(x, z) { return (this.sand.inside(x, z) ? this.sand.surfaceAt(x, z) : 0) + LIFT; }

  // ---------- outline drawing ----------
  begin(p) { this.points = [{ x: p.x, z: p.z }]; this.closed = false; this.rebuild(); }
  add(p) {
    const l = this.points[this.points.length - 1];
    if (l && Math.hypot(p.x - l.x, p.z - l.z) < 0.15) return false;
    this.points.push({ x: p.x, z: p.z });
    this.rebuild();
    return true;
  }
  cancel() { this.points = []; this.closed = false; this.rebuild(); if (this.paint) this.paint.cancel(); }
  link(a, b) { this.paint.link(a, b); }

  // close the outline; returns { polygon, spots } or null if it is too small to mean anything
  finish() {
    const pts = this.points;
    if (pts.length < 6) { this.cancel(); return null; }
    const area = Math.abs(polyArea(pts));
    if (area < 0.8) { this.cancel(); return null; }
    this.closed = true;
    this.rebuild();
    // dig spots on a grid inside the outline, a bucket's width apart
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const sp = 0.85, spots = [];
    for (let z = z0 + sp / 2; z < z1; z += sp) for (let x = x0 + sp / 2; x < x1; x += sp) {
      if (inPoly(x, z, pts) && this.sand.inside(x, z, 0.3)) spots.push(new THREE.Vector3(x, 0, z));
    }
    if (!spots.length) { const c = centroid(pts); spots.push(new THREE.Vector3(c.x, 0, c.z)); }
    // dig the area twice over so it really gets hollowed out
    const second = spots.map((s) => s.clone().add(new THREE.Vector3(0.3, 0, 0.3)));
    return { polygon: pts.map((p) => ({ ...p })), spots: [...spots, ...second.filter((s) => inPoly(s.x, s.z, pts))] };
  }

  clearArea() { if (this.closed) this.cancel(); }

  rebuild() {
    const pts = this.points;
    this.line.visible = pts.length > 1;
    this.fill.visible = this.closed && pts.length > 2;
    if (pts.length < 2) return;
    const loop = this.closed ? [...pts, pts[0]] : pts;
    const W = 0.065;
    const pos = [], idx = [];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[Math.max(0, i - 1)], b = loop[Math.min(loop.length - 1, i + 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
      const p = loop[i];
      for (const s of [-1, 1]) {
        const x = p.x - tz * W * s, z = p.z + tx * W * s;
        pos.push(x, this.ground(x, z), z);
      }
      if (i > 0) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.line.geometry.dispose(); this.line.geometry = g;
    if (this.fill.visible) {
      const contour = pts.map((p) => new THREE.Vector2(p.x, p.z));
      if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const fp = [];
      for (const v of contour) fp.push(v.x, this.ground(v.x, v.y) - 0.01, v.y);
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
      fg.setIndex(tris.flat());
      this.fill.geometry.dispose(); this.fill.geometry = fg;
    }
    this.lastFrame = this.sand.frame;
  }

  // ---------- X marks for waiting orders ----------
  update(excavator, fleet) {
    let changed = false;
    if (fleet) { tickAreas(fleet); if (this.paint.update(fleet)) changed = true; }
    // a helper's own scoops (for a friend) get no X: only the child's taps do
    // (perf pass 1: gathered into a kept list and compared as numbers, so a frame where nothing changed makes no
    // garbage: no filtered arrays, no strings)
    const list = this.list, tg = excavator.target;
    list.length = 0;
    if (tg && tg.order && !tg.area && !tg.help && excavator.state !== 'digging') list.push(tg);
    for (const o of excavator.orders) { if (list.length >= MAX_X) break; if (!o.area && !o.help) list.push(o); }
    // a Fill order (job ring) is marked where it tips (o.dumpAt), not where it scoops; Fill and Dump get a ring, not an X
    const key = this.key;
    let same = key.length === list.length * 3;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], p = at(o), kx = Math.round(p.x * 100), kz = Math.round(p.z * 100), kr = o.fill || o.drop ? 1 : 0;
      if (same && (key[i * 3] !== kx || key[i * 3 + 1] !== kz || key[i * 3 + 2] !== kr)) same = false;
      key[i * 3] = kx; key[i * 3 + 1] = kz; key[i * 3 + 2] = kr;
    }
    key.length = list.length * 3;
    const sandMoved = this.sand.frame - this.lastFrame > 20 && (excavator.state === 'digging' || this.sand.busy());
    if (!same || sandMoved) {
      changed = true;
      let c = 0, n = 0;
      for (const o of list) {
        const p = at(o), y = this.ground(p.x, p.z);
        if (o.fill || o.drop) {
          this.m.compose(_p.set(p.x, y, p.z), this.q.identity(), ONE);
          this.os.setMatrixAt(n++, this.m);
          continue;
        }
        for (const a of [Math.PI / 4, -Math.PI / 4]) {
          this.q.setFromAxisAngle(UP, a);
          this.m.compose(_p.set(o.x, y, o.z), this.q, ONE);
          this.xs.setMatrixAt(c++, this.m);
        }
      }
      this.xs.count = c; this.os.count = n;
      this.xs.instanceMatrix.needsUpdate = true; this.os.instanceMatrix.needsUpdate = true;
    }
    // the area outline goes once the digger has no area spots left
    const areaLeft = excavator.orders.some((o) => o.area) || (excavator.target && excavator.target.area);
    if (this.closed && !areaLeft) { this.cancel(); changed = true; }
    else if (this.points.length > 1 && sandMoved) { this.rebuild(); changed = true; }
    return changed;
  }
}

const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const at = (o) => (o.fill && o.dumpAt) || o;

function polyArea(p) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j].x + p[i].x) * (p[j].z - p[i].z); return a / 2; }
function centroid(p) { let x = 0, z = 0; for (const q of p) { x += q.x; z += q.z; } return { x: x / p.length, z: z / p.length }; }
function inPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
