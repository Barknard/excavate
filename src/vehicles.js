// The rest of the construction fleet: ten detailed toy machines that share the sandbox with the excavator and the crane.
//
// ============================== Shared Machine API (main.js and input.js use exactly this) ==============================
//  new Machine({ sand, audio, particles, terrain, home: { x, z, heading }, fleet, dotTexture })
//    (every class below takes these same options; fleet is the shared array of all machines incl. the excavator)
//  fields
//    root      THREE.Group, add it to the scene
//    kind      'bulldozer' | 'grader' | 'loader' | 'skidsteer' | 'backhoe' | 'dumptruck' | 'mixer' | 'roller' | 'watertruck'
//              | 'flatbed' | 'logtruck' | 'rockbreaker' | 'snowplow' (the last three: the Nature Preserve's machines)
//    label     'Bulldozer', 'Motor Grader', 'Wheel Loader', 'Skid Steer', 'Backhoe', 'Dump Truck', 'Cement Mixer',
//              'Road Roller', 'Water Truck', 'Flatbed Truck', 'Log Truck', 'Rock Breaker', 'Snowplow'
//    action    'push' | 'grade' | 'scoop' | 'dig' | 'haul' | 'pour' | 'roll' | 'spray' | 'carry' | 'logs' | 'break' | 'plow'
//    state     'asleep' | 'waking' | 'ready' | 'working' | 'driving' | 'sleeping' | 'parking'
//    heading   radians (forward = (sin h, cos h) on x,z)
//    target    the order being worked on (THREE.Vector3) or null
//    drive     current drive goal { x, z } or null
//    orders    queued orders: THREE.Vector3, .area = true for spots planned from a painted area
//              (area passes also carry .to = { x, z }, loader spots .dumpAt = { x, z }; .cells = the painted cells
//              that order works, faded when it is done; .help = the machine it digs for; .haul = a dump truck load)
//    area      the painted Region it is working (region.js), or null; its paint fades cell by cell as the work is done
//    helping   the machine it was called over to help (it digs for it), or null; haulMate (a digger): its dump truck
//    job       dump truck / mixer teamwork: { kind: 'bring' | 'away' | 'fill', mate, left, ... } or null
//    parked, selected (set by main; the selection box is drawn by main)
//    radius    footprint radius for collisions (a circle that covers the machine)
//    halfSize  { x: half width, y: height, z: half length } for main's selection box (centred on root, see boxOffset)
//    boxOffset { x, y, z } extra: where that box is centred relative to root in the machine's own frame (usually z only)
//    discs     extra: [[zOffset, r], ...] a tighter footprint (circles along the machine's length) used between fleet machines
//    load, capacity (haulers and loaders)
//  methods
//    update(dt, time) -> true while anything moves or animates (asleep machines return false at ~no cost)
//    hitPoints() -> array of world THREE.Vector3 for tap picking
//    isAwake(), wake(), sleep(), tapOnMachine() (wake if asleep, else a friendly rev and toot)
//    command(worldPoint) -> true (queues the order, up to 8 taps waiting; wakes the machine if asleep). A tap always wins
//      over helping a friend. Dump truck: "bring a load of sand here" (a free digger is called to fill it; with nobody
//      free and an empty bed it just drives there). Mixer with a low drum: a free loader or skid steer tops it up first.
//    workArea(Region | polygon [{x,z}]) -> true (the painted patch becomes this machine's plan; paint added while it
//      works joins the area). Diggers then call a free empty dump truck to carry the sand away; a dump truck brings
//      up to three loads into the patch, filled by a digger it calls over.
//    readyForLoad(helper) (dump truck, mixer): parked beside that helper and able to take sand (a helper waits for it)
//    cancelOrders(), park(), unpark()
//    haulers (DumpTruck, MixerTruck): canReceive(), bedWorld() -> THREE.Vector3, receive(vol, moist, mat) -> volume taken
//      (mat: the kind of ground poured in, 0 sand, 1 soil, 2 gravel, 3 clay; a load is the kind most of it is, in loadMat)
//  export createFleet({ sand, audio, particles, terrain, fleet, dotTexture, around: { x, z }, kinds }) -> the machines
//    made (kinds: the classes to make; default SANDBOX_MACHINES, plus NEW_MACHINES with ?preserve=1 or ?newmachines=1)
//  export SANDBOX_MACHINES, NEW_MACHINES (LogTruck, RockBreaker, Snowplow: made for the Nature Preserve)
//  export findReceiver(fleet, x, z, reach = 1.4) -> a hauler whose bed is within reach of (x, z) and can take sand, or null
//    (for the excavator: dump into a waiting truck instead of the sand)
//  export mergeMachine(m): draws a machine's parts in a few draw calls (merge.js); createFleet does it for the whole
//    fleet, the excavator and the crane included (m.merged). Parts, names and pivots stay as they were.
//  An idle, empty dump truck drives over to wait beside a working wheel loader. It does the same for the excavator
//  only when excavator.feedsTrucks is true (set that once the excavator's dump step uses findReceiver).
//  command() returns false only while the machine is parked.
//  Teamwork (team.js): only a free machine is ever called (awake or asleep, no orders, not parked, not on a job);
//  one helper per job; fleet.onTeam(a, b) is called when a calls b over (main draws the dotted link).
//  Cement mixer fill scheme: the drum starts 3/4 full, taken in a thin even skim from the sand round its parking spot;
//  a wheel loader can top it up (receive), and if it is empty when sent to pour it "mixes" a new drum for 3 s, skimming
//  the sand within ~3.4 units of where it stands. It pours its whole drum (or an even share per spot of an area) as
//  fully wet sand, or as the kind picked on its job ring (setPour: 'cement' the default wet mix, 'sand', 'soil',
//  'gravel', 'clay', or 'water' from its own tank, see MIX_POURS). Its chute swings and slides out (up to 2.5x) so the
//  pour lands right on the spot, also from where it stands when the spot is in reach behind it.
//  Bucket and bed loads are not part of sand.serialize().
// ======================================================================================================================
//
// All sand edits are mass-conserving: sand is taken with sand.cutBelow and put back with sand.addMound (or evened out
// with flattenRect). The only thing added from nowhere is the water truck's water (sand.addWater), and the gravel a
// rock breaker leaves where it broke a rock up (the rock prop goes, a thin patch of gravel ground is what is left).
import * as THREE from 'three';
import { GROUND } from './sim.js';
import { toon, addOutlineNormals, outlineMaterial, hazardTexture, grilleTexture, glassTexture } from './toon.js';
import { Beacon, mergeColored } from './beacon.js';
import * as D from './detail.js';
import * as FD from './fleetdetail.js';
import { mergeRig } from './merge.js';
import { routeSearch } from './nav.js';
import { areaFeel } from './travel.js';
import { CHUNK, NCX, NCZ, MAP_X0, MAP_Z0 } from './chunks.js';
import { settle, settled, takenBy, overlapAt, blocked, traffic, bump, backOff, standOff, sideStep, clearOf, askAside, takeGiveWay, passGiveWay, standoff, moved as movedNow } from './contact.js';
import { Ride, Heft, rut, wade, trackSag, sagAt, SAG_N } from './ride.js';
import { Region, inArea } from './region.js';
import { DIGGERS, BUCKETERS, YIELD, recruit, greet, helpOrder, letGo, areasOf, sourceSpot, haulAwaySpots, freshPart, isFree } from './team.js';

// ------------------------------------------------------------------ palette
const Y = 0xf2b705, YD = 0xd99a00, DK = 0x3a3e45, BK = 0x1f2124, ST = 0xd7dce3, RD = 0xc8452f, RB = 0x2b2d30;
const WH = 0xf1efe8, OR = 0xee7a22, BL = 0x3d86c6, GR = 0x8a9097, CH = 0xeef1f4, AMB = 0xffa531, LR = 0xd84a3a;

const TAU = Math.PI * 2;
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapAngle = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;
const SLEEP_AFTER = 25;
const NAP_AFTER = 2.5;            // woken only to make way: back to sleep this long after it got clear
const MAX_TAPS = 8;

// ------------------------------------------------------------------ geometry helpers
function rbox(w, h, d, r = 0.04) {
  r = Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002);
  const s = new THREE.Shape();
  const x = -w / 2 + r, y = -h / 2 + r, W = w - 2 * r, H = h - 2 * r;
  s.moveTo(x, y); s.lineTo(x + W, y); s.lineTo(x + W, y + H); s.lineTo(x, y + H); s.lineTo(x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, seg = 16, r2) => new THREE.CylinderGeometry(r2 ?? r, r, h, seg);
const pin = (r, len, seg = 12) => cyl(r, len, seg).rotateZ(Math.PI / 2);          // along x
const rod = (r, len, seg = 12) => cyl(r, len, seg).rotateX(Math.PI / 2);          // along z
const sphere = (r, a = 12, b = 8) => new THREE.SphereGeometry(r, a, b);
// profile in (z,y) extruded across x, centred on x
function profile(points, width, bevel = 0.015) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -width / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
function tube(points, r, seg = 20) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(c, seg, r, 6, false);
}
const torus = (R, r, a = 20, b = 6) => new THREE.TorusGeometry(R, r, b, a);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// ------------------------------------------------------------------ shared materials
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    vc: toon(0xffffff, { vertexColors: true }),
    glass: toon(0xffffff, { map: glassTexture() }),
    hazard: toon(0xffffff, { map: hazardTexture() }),
    grille: toon(0xffffff, { map: grilleTexture() }),
    sand: toon(0xe3c286),
    wet: toon(0xa08a66),
    steelBasic: new THREE.MeshBasicMaterial({ color: 0xc9ced6 }),
  };
  return MATS;
}
// a load's look for each kind of ground (0 sand, 1 soil, 2 gravel, 3 clay); sand keeps the old load colour
let LOOKS = null;
function loadLook(k) {
  if (!LOOKS) LOOKS = [mats().sand, ...GROUND.slice(1).map((g) => toon(g.gcol[0]))];
  return LOOKS[k] || LOOKS[0];
}
// count what goes into a load by kind (call before adding vol to o.load); the load is whatever most of it is
function loadKind(o, k, vol) {
  const t = o.loadK || (o.loadK = new Float32Array(4));
  if (!(o.load > 1e-6)) { t.fill(0); o.loadMat = k; }
  t[k] += vol;
  if (t[k] > t[o.loadMat | 0]) o.loadMat = k;
}

// Collects pieces for one rigid part (detail.js): one toon mesh on the shared atlas (glass, hazard and grille pictures
// folded in), one outline, one fine-detail mesh drawn only up close, and a mesh for clear glass.
const CB = D.DB;

function marker(parent, name, x, y, z) {
  const o = new THREE.Object3D();
  o.name = name; o.position.set(x, y, z);
  parent.add(o);
  return o;
}

// ------------------------------------------------------------------ common parts
// A tyre with chunky tread, a painted rim, hub and lug nuts. Axis along x; outer face toward sx.
function wheel(b, r, w, sx = 1, rim = Y, { x = 0, y = 0, z = 0, lugs = 14, dual = false } = {}) {
  const pr = [[r * 0.62, -w / 2], [r * 0.9, -w / 2], [r * 0.98, -w * 0.42], [r, -w * 0.25], [r, w * 0.25], [r * 0.98, w * 0.42], [r * 0.9, w / 2], [r * 0.62, w / 2]]
    .map(([a, c]) => new THREE.Vector2(a, c));
  const tyre = new THREE.LatheGeometry(pr, 22).rotateZ(Math.PI / 2);
  b.add(tyre, RB, x, y, z);
  for (let k = 0; k < lugs; k++) {
    const a = k / lugs * TAU;
    const side = k % 2 ? 1 : -1;
    b.add(box(w * 0.46, 0.055, r * 0.22), BK, x + side * w * 0.2, y + Math.cos(a) * r, z + Math.sin(a) * r, a, side * 0.35, 0, false);
  }
  const face = sx * w * 0.42;
  b.add(cyl(r * 0.6, w * 0.86, 18).rotateZ(Math.PI / 2), rim, x, y, z);                  // rim barrel
  b.add(cyl(r * 0.64, 0.035, 18).rotateZ(Math.PI / 2), rim, x + face, y, z);             // rim lip
  b.add(cyl(r * 0.26, 0.08, 12).rotateZ(Math.PI / 2), ST, x + face + sx * 0.02, y, z);   // hub
  b.add(cyl(r * 0.12, 0.05, 10).rotateZ(Math.PI / 2), DK, x + face + sx * 0.07, y, z, 0, 0, 0, false); // hub cap
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * TAU;
    b.add(cyl(0.018, 0.05, 6).rotateZ(Math.PI / 2), CH, x + face + sx * 0.05, y + Math.cos(a) * r * 0.18, z + Math.sin(a) * r * 0.18, 0, 0, 0, false);
  }
  if (dual) b.add(cyl(r * 0.6, 0.02, 18).rotateZ(Math.PI / 2), DK, x, y, z, 0, 0, 0, false);
  D.wheelExtras(b, r, w, sx, x, y, z);   // bead ring, rim holes and a valve, up close
  // a raised shoulder rib between the lugs on both sides of the tread
  for (const side of [-1, 1]) b.f(new THREE.TorusGeometry(r * 0.985, 0.012, 4, 22).rotateY(Math.PI / 2), BK, x + side * w * 0.36, y, z);
}

// a closed cab with glass all round; returns the roof top height
function cab(b, { x = 0, y, z, w, h, d, frame = Y, roof = Y, mirror = 1, glassBack = true, wiper = true, lever = false }) {
  const m = mats(), cg = D.clearGlass();
  const gh = h * 0.8, gy = y + h * 0.52, g0 = gy - gh / 2, g1 = gy + gh / 2;
  // a real little room: floor, low walls under the glass, a header band over it, a dark back wall inside
  b.add(box(w - 0.06, 0.04, d - 0.06), DK, x, y + 0.02, z, 0, 0, 0, false);
  b.add(box(w - 0.04, g0 - y, 0.04), frame, x, (y + g0) / 2, z + d / 2 - 0.02);
  for (const sx of [-1, 1]) b.add(box(0.04, g0 - y, d - 0.04), frame, x + sx * (w / 2 - 0.02), (y + g0) / 2, z);
  b.add(box(w - 0.04, y + h - g1, 0.04), frame, x, (g1 + y + h) / 2, z + d / 2 - 0.02);
  for (const sx of [-1, 1]) b.add(box(0.04, y + h - g1, d - 0.04), frame, x + sx * (w / 2 - 0.02), (g1 + y + h) / 2, z);
  const bt = glassBack ? gy + gh * 0.1 - gh * 0.375 : y + h;
  b.add(box(w - 0.04, bt - y, 0.04), frame, x, (y + bt) / 2, z - d / 2 + 0.02);
  b.add(box(w - 0.12, bt - y - 0.04, 0.02), DK, x, (y + bt) / 2, z - d / 2 + 0.05, 0, 0, 0, false);
  if (glassBack) b.add(box(w - 0.04, y + h - (gy + gh * 0.475), 0.04), frame, x, (gy + gh * 0.475 + y + h) / 2, z - d / 2 + 0.02);
  // clear glass all round, so the driver shows through
  b.add(box(w - 0.1, gh, 0.02), cg, x, gy, z + d / 2 - 0.01, 0, 0, 0, false);
  if (glassBack) b.add(box(w - 0.1, gh * 0.75, 0.02), cg, x, gy + gh * 0.1, z - d / 2 + 0.01, 0, 0, 0, false);
  b.add(box(0.02, gh, d - 0.12), cg, x + w / 2 - 0.01, gy, z, 0, 0, 0, false);
  b.add(box(0.02, gh, d - 0.12), cg, x - w / 2 + 0.01, gy, z, 0, 0, 0, false);
  for (const [px, pz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]])
    b.add(box(0.07, h + 0.02, 0.07), frame, x + px * (w / 2 - 0.02), y + h / 2, z + pz * (d / 2 - 0.02)); // pillars
  b.add(box(w + 0.02, 0.07, 0.07), frame, x, y + 0.04, z + d / 2 - 0.02);                    // sills
  b.add(box(0.07, 0.07, d), frame, x + w / 2 - 0.02, y + 0.04, z);
  b.add(box(0.07, 0.07, d), frame, x - w / 2 + 0.02, y + 0.04, z);
  b.add(rbox(w + 0.1, 0.09, d + 0.12, 0.035), roof, x, y + h + 0.045, z);                    // roof
  b.add(box(w, 0.025, 0.07), DK, x, y + h + 0.03, z + d / 2 + 0.07, 0.1, 0, 0);               // sun visor (short, so the driver shows)
  // door frame and hinges on the left side, a gutter strip round the roof, an aerial with a ball on top
  D.seam(b, x + w / 2, gy - 0.02, z + 0.02, d - 0.2, gh + 0.06, 'x', frame === Y ? YD : DK, 0.03);
  D.boltLine(b, [x + w / 2 + 0.01, gy + gh * 0.32, z + d / 2 - 0.09], [x + w / 2 + 0.01, gy - gh * 0.32, z + d / 2 - 0.09], 2, 'x', 1.6, DK);
  b.f(box(w + 0.12, 0.018, 0.02), DK, x, y + h + 0.005, z + d / 2 + 0.06);
  b.f(box(w + 0.12, 0.018, 0.02), DK, x, y + h + 0.005, z - d / 2 - 0.06);
  b.add(cyl(0.008, 0.36, 5), BK, x - w / 2 + 0.06, y + h + 0.27, z - d / 2 + 0.02, -0.12, 0, 0, false);
  b.add(sphere(0.022, 6, 4), RD, x - w / 2 + 0.06, y + h + 0.45, z - d / 2 - 0.0, 0, 0, 0, false);
  // two little work lights on the back corners of the roof
  for (const sx of [-1, 1]) D.workLight(b, x + sx * (w / 2 - 0.1), y + h + 0.15, z - d / 2 + 0.02, -1, 0.85);
  if (wiper) {
    for (const wx of w > 1.4 ? [-w * 0.22, w * 0.18] : [w * 0.05]) D.wiper(b, x + wx, g0 + 0.03, z + d / 2, gh * 0.62, 0.55, 1);
  }
  // seat, dashboard and the driver (on the left in a wide truck cab, with an empty seat for a friend)
  D.driver(b, { x, y, z, w, h, d, lever, hat: frame === Y ? WH : undefined });
  // mirror on a stalk and a door handle
  if (mirror) {
    for (const sx of mirror === 2 ? [1, -1] : [1]) {
      b.add(cyl(0.014, 0.42, 6), DK, x + sx * (w / 2 + 0.1), y + h * 0.55, z + d / 2 - 0.05, 0, 0, sx * 0.5);
      b.add(rbox(0.04, 0.2, 0.13, 0.015), DK, x + sx * (w / 2 + 0.2), y + h * 0.72, z + d / 2 - 0.05);
      b.addT(box(0.012, 0.16, 0.1), m.glass, x + sx * (w / 2 + 0.225), y + h * 0.72, z + d / 2 - 0.05);
    }
  }
  b.add(box(0.012, 0.012, 0.16), BK, x + w / 2 + 0.012, y + h * 0.45, z - d * 0.1);
  b.add(cyl(0.016, h * 0.55, 6), YD, x + w / 2 + 0.05, y + h * 0.4, z + d / 2 - 0.1);         // grab handle
  return y + h + 0.09;
}

// a lamp housing pointing along +z (or -z with dir -1); returns the lens centre
function lamp(b, x, y, z, dir = 1, s = 1) {
  b.add(rbox(0.17 * s, 0.13 * s, 0.1 * s, 0.025), DK, x, y, z);
  b.add(torus(0.05 * s, 0.012 * s, 12, 4), CH, x, y, z + dir * 0.05 * s, 0, 0, 0, false);
  return [x, y, z + dir * 0.052 * s];
}

function stack(b, x, y0, z, h, r = 0.055) {
  b.add(cyl(r, h, 10), DK, x, y0 + h / 2, z);
  b.add(cyl(r * 1.35, h * 0.35, 10), CH, x, y0 + h * 0.45, z, 0, 0, 0, false);    // heat shield
  b.add(cyl(r * 1.2, 0.12, 10), BK, x, y0 + h + 0.03, z + 0.02, 0.45, 0, 0);        // bent cap
  return [x, y0 + h + 0.08, z + 0.05];
}

function precleaner(b, x, y, z) {
  b.add(cyl(0.035, 0.22, 8), DK, x, y + 0.11, z);
  b.add(cyl(0.085, 0.14, 12, 0.07), BK, x, y + 0.27, z);
  b.add(cyl(0.07, 0.03, 12), DK, x, y + 0.355, z);
}

function rails(b, pts, r = 0.02, color = YD) { b.add(tube(pts, r, 14), color); }

function ladder(b, x, y0, y1, z, w = 0.26, color = DK) {
  const h = y1 - y0;
  b.add(box(0.03, h, 0.03), color, x - w / 2, y0 + h / 2, z);
  b.add(box(0.03, h, 0.03), color, x + w / 2, y0 + h / 2, z);
  for (let yy = y0 + 0.12; yy < y1; yy += 0.17) b.add(box(w, 0.025, 0.06), color, x, yy, z, 0, 0, 0, false);
}

// ------------------------------------------------------------------ hydraulic ram (instance part)
const RAM_GEO = new Map();
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rx = new THREE.Vector3(), _ry = new THREE.Vector3(), _rz = new THREE.Vector3(), _rm = new THREE.Matrix4();
class Ram {
  // a barrel and a shiny rod drawn between two points in the parent's frame; xs: lateral offsets (twin rams)
  constructor(parent, rB, lenB, color = Y, xs = [0]) {
    const key = [rB, lenB, color, xs.join(',')].join('|');
    let g = RAM_GEO.get(key);
    if (!g) {
      const cb = new CB();
      for (const x of xs) {
        cb.add(rod(rB, lenB, 12).translate(x, 0, lenB / 2), color);
        cb.add(rod(rB * 1.25, 0.08, 12).translate(x, 0, lenB - 0.04), DK);
        cb.add(rod(rB * 1.2, 0.12, 12).translate(x, 0, 0.03), DK);
        cb.add(pin(rB * 0.55, rB * 2.6, 8).translate(x, 0, 0), ST, 0, 0, 0, 0, 0, 0, false);
      }
      const tmp = new THREE.Group();
      cb.build(tmp, { thickness: 0.014 });
      const rc = new CB();
      for (const x of xs) {
        rc.add(rod(rB * 0.55, 1, 10).translate(x, 0, 0.5), ST, 0, 0, 0, 0, 0, 0, false);
      }
      const tr = new THREE.Group();
      rc.build(tr, { thickness: 0 });
      g = { barrel: tmp.children, rod: tr.children };
      RAM_GEO.set(key, g);
    }
    this.lenB = lenB;
    this.group = new THREE.Group();
    parent.add(this.group);
    for (const c of g.barrel) { const mm = new THREE.Mesh(c.geometry, c.material); mm.castShadow = c.castShadow; mm.renderOrder = c.renderOrder; this.group.add(mm); }
    this.rod = new THREE.Group();
    this.group.add(this.rod);
    for (const c of g.rod) { const mm = new THREE.Mesh(c.geometry, c.material); mm.castShadow = true; this.rod.add(mm); }
  }
  set(a, b) {
    _rz.subVectors(b, a);
    const len = _rz.length();
    _rz.multiplyScalar(1 / Math.max(1e-6, len));
    _rx.set(1, 0, 0).addScaledVector(_rz, -_rz.x).normalize();
    _ry.crossVectors(_rz, _rx);
    _rm.makeBasis(_rx, _ry, _rz);
    this.group.position.copy(a);
    this.group.quaternion.setFromRotationMatrix(_rm);
    const rl = Math.max(0.05, len - this.lenB * 0.82);
    this.rod.position.z = len - rl;
    this.rod.scale.set(1, 1, rl);
  }
}

// ------------------------------------------------------------------ templates (one model per kind, shared by clones)
const TEMPLATES = new Map();
const _fg = new THREE.Vector3();
const ZERO_END = [0];
// wheels and axles marked with userData.contact; axles (and the roller's drum yoke) get a parent group of their own
// to rock side to side in, so their spin is untouched
function gatherContacts(model) {
  const found = [];
  model.traverse((g) => { if (g.userData && g.userData.contact) found.push(g); });
  return found.map((g) => {
    const c = g.userData.contact;
    let node = g;
    if (c.xs) {
      const w = new THREE.Group(); w.name = g.name + 'Rock';
      w.position.copy(g.position);
      g.parent.add(w); w.add(g); g.position.set(0, 0, 0);
      node = w;
    }
    return { node, r: c.r, xs: c.xs || null, hub: c.hub || [0, 0, 0], px: node.position.x, py: node.position.y, pz: node.position.z, off: 0, roll: 0 };
  });
}

function template(kind, build) {
  let t = TEMPLATES.get(kind);
  if (!t) { t = build(); TEMPLATES.set(kind, t); }
  return t.clone(true);
}

// ------------------------------------------------------------------ polygon helpers (for workArea)
// A work area is a painted Region (region.js); an old outline polygon still works and is turned into one first.
const pointInPolygon = (x, z, area, grow = 0) => inArea(area, x, z, grow);
const polyInfo = (reg) => reg.info();
// where the line p + d*t first and last crosses the painted area: [tmin, tmax] or null
const clipLine = (reg, px, pz, dx, dz) => reg.clip(px, pz, dx, dz);
// work spots that cover every painted cell, about `spacing` apart (wider when there would be more than `cap`)
const gridInside = (reg, spacing, cap) => reg.cover(spacing, cap, 0.6);

// ======================================================================================================================
//                                                    Machine (base)
// ======================================================================================================================
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
let LIM = 30;

// How heavy each machine is and how it sits on its springs (see Heft in ride.js). mass: its own weight (1 = middling);
// load: extra weight when full; spread: tracks and wide drums spread the weight (1 = tyres); bounce: how lively the
// springs are; lean: extra roll on side slopes; freq, damp: the springs when empty; ruts: heavy tyres groove soft
// ground; slosh: a tank of water that surges about.
const HEFT = {
  bulldozer: { mass: 1.7, spread: 2.4, track: true, bounce: 0.3, lean: 0.03, freq: 2.2, damp: 0.42 },
  grader: { mass: 1.25, spread: 1.15, bounce: 0.85, lean: 0.12, freq: 2.5, damp: 0.33, ruts: true },
  loader: { mass: 1.4, load: 0.55, spread: 1.15, bounce: 0.9, lean: 0.12, freq: 2.6, damp: 0.32, ruts: true },
  skidsteer: { mass: 0.6, load: 0.3, spread: 0.9, bounce: 1.15, lean: 0.1, freq: 3.0, damp: 0.27, ruts: true },
  backhoe: { mass: 1.0, load: 0.25, bounce: 1.0, lean: 0.12, freq: 2.7, damp: 0.3, ruts: true },
  dumptruck: { mass: 1.1, load: 1.2, spread: 1.15, bounce: 1.1, lean: 0.14, freq: 2.7, damp: 0.26, ruts: true },
  mixer: { mass: 1.35, load: 0.7, spread: 1.15, bounce: 0.95, lean: 0.13, freq: 2.6, damp: 0.3, ruts: true },
  watertruck: { mass: 1.15, load: 0.75, spread: 1.15, bounce: 1.0, lean: 0.13, freq: 2.6, damp: 0.3, ruts: true, slosh: 1 },
  flatbed: { mass: 1.05, load: 0.6, spread: 1.15, bounce: 1.05, lean: 0.13, freq: 2.7, damp: 0.28, ruts: true },
  logtruck: { mass: 1.15, load: 0.7, spread: 1.15, bounce: 1.05, lean: 0.13, freq: 2.7, damp: 0.28, ruts: true },
  rockbreaker: { mass: 1.1, spread: 2.0, track: true, bounce: 0.35, lean: 0.04, freq: 2.4, damp: 0.45 },
  snowplow: { mass: 1.2, spread: 1.15, bounce: 1.0, lean: 0.13, freq: 2.6, damp: 0.3, ruts: true },
  roller: { mass: 1.9, spread: 1.5, bounce: 0.25, lean: 0.04, freq: 2.3, damp: 0.75 },
};

export class Machine {
  constructor(opts, spec) {
    const { sand, audio, particles, terrain, home, fleet, dotTexture } = opts;
    this.sand = sand; this.audio = audio; this.particles = particles; this.terrain = terrain || null;
    this.fleet = fleet || [];
    this.dotTexture = dotTexture || (particles && particles.dotTexture) || null;
    this.spec = spec;
    this.kind = spec.kind; this.label = spec.label; this.action = spec.action;
    this.radius = spec.radius; this.halfSize = spec.halfSize; this.boxOffset = spec.boxOffset || { x: 0, y: 0, z: 0 };
    this.discs = spec.discs;
    this.capacity = spec.capacity || 0;
    this.root = new THREE.Group();
    this.root.name = spec.kind;
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.home = home ? { x: home.x, z: home.z, heading: home.heading || 0 } : { x: 0, z: 0, heading: 0 };
    this.heading = this.home.heading;
    this.root.position.set(this.home.x, 0, this.home.z);
    this.pitch = 0; this.roll = 0;
    this.state = 'asleep';
    this.target = null; this.drive = null; this.orders = []; this.steps = [];
    this.keepClear = null;
    this.parked = false; this.parkWanted = false; this.selected = false;
    this.idle = 0; this.t = 0; this.lights = 0; this.rpm = 0; this.work = 0; this.shake = 0; this.quiet = false;
    this.load = 0; this.loadMoist = 0; this.loadMat = 0;   // loadMat: the kind of ground in the load (0 sand, 1 soil, 2 gravel, 3 clay)
    this.v = 0; this.turn = 0; this.kappa = 0; this.steerVis = 0; this.reversing = false;
    this.travel = 0; this.printAcc = 0; this.pressAcc = 0; this.blockT = 0; this.kt = 0; this.kb = 0; this.kf = 0; this.lastTry = 0;
    this.hp = [];
    this.dt = 1 / 60; this.slow = 1;
    this.mo = { v: 0 };
    LIM = (sand.bound ?? sand.size / 2) - 2;   // bound: half the sandbox (the Nature Preserve: most of its map)

    this.model = template(spec.kind, () => this.constructor.buildTemplate());
    this.body.add(this.model);
    this.rig();
    this.contacts = gatherContacts(this.model);
    this.sinkY = 0; this.grip = 1; this.turnGrip = 1; this.slip = 0; this.climb = 0; this.wet = 0;
    this.heftSpec = HEFT[spec.kind] || {};
    this.heft = new Heft(this.heftSpec);
    this.rutAt = null; this.rutAcc = 0;
    this.addInstanceParts();
    this.voice = audio && typeof audio.machineVoice === 'function' ? audio.machineVoice(spec.voice || {}) : null;
    this.placeOnGround(1);
    this.root.updateMatrixWorld(true);
  }

  part(name) { return this.model.getObjectByName(name); }

  // per-instance things: beacon, lamp lenses and glows, exhaust tip, hit points
  addInstanceParts() {
    const s = this.spec;
    const bm = this.part('beaconAt');
    this.beacon = new Beacon({ dotTexture: this.dotTexture, scale: s.beaconScale || 1, drop: bm ? bm.position.y : 2, ground: (x, z) => this.ground(x, z) });
    (bm || this.body).add(this.beacon.group);
    this.exhaustTip = this.part('exhaustAt') || this.body;
    this.lensMat = new THREE.MeshBasicMaterial({ color: 0x6d6a5c });
    this.glowMats = [];
    let lk = 0, lm;
    const lensGeo = new THREE.CircleGeometry(0.045, 12);
    while ((lm = this.part('lamp' + lk))) {
      const dir = lm.userData.dir || 1;
      const lens = new THREE.Mesh(lensGeo, this.lensMat);
      if (dir < 0) lens.rotation.y = Math.PI;
      lens.scale.setScalar(lm.userData.s || 1);
      lm.add(lens);
      const gm = new THREE.SpriteMaterial({ map: this.dotTexture, color: 0xfff2c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(gm);
      sp.scale.setScalar(0.5);
      sp.position.z = 0.04 * dir;
      sp.visible = false;
      lm.add(sp);
      this.glowMats.push(sp);
      lk++;
    }
    this.hitLocal = (s.hits || [[0, 0.8, 0]]).map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.hp = this.hitLocal.map(() => new THREE.Vector3());
  }

  rig() { /* subclasses: find named parts, add rams and instanced tracks */ }

  // ======================= helpers =======================
  ground(x, z) { return this.sand.heightAt(x, z); }
  fwd() { return [Math.sin(this.heading), Math.cos(this.heading)]; }
  // a point in the machine's ground frame (ignores pitch and roll) -> world x,z (written into out)
  local(lx, lz, out = _v) {
    const h = this.heading, p = this.root.position;
    out.x = p.x + Math.sin(h) * lz + Math.cos(h) * lx;
    out.z = p.z + Math.cos(h) * lz - Math.sin(h) * lx;
    out.y = 0;
    return out;
  }
  // world x,z -> machine frame [lx, lz]
  toLocal(x, z) {
    const h = this.heading, p = this.root.position;
    const dx = x - p.x, dz = z - p.z;
    return [dx * Math.cos(h) - dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h)];
  }
  clampXZ(x, z, m = 0) { const L = LIM - m; return [clamp(x, -L, L), clamp(z, -L, L)]; }

  // sits on the sand through a soft suspension (ride.js): k >= 1 jumps straight there, otherwise it springs there.
  // Tracks are sampled all along their length; wheels at the axles and in between. On top of the ground's own tilt the
  // springs carry the load's pose and the body's sway (squat, dive, roll in turns, slosh): see Heft in ride.js.
  placeOnGround(k) {
    const ps = this.root.position, f = this.spec.foot, H = this.heft, dt = this.dt || 1 / 60;
    if (!this.ride) {
      const track = this.spec.steer === 'track';
      this.ride = new Ride(f.l, f.w, { samples: track ? 5 : 3, freq: H.freq, damp: H.damp });
      H.ride = this.ride;
      this.groundFn = (x, z) => this.ground(x, z);
    }
    const R = this.ride;
    if (k >= 1) { H.sense(this.sand, ps.x, ps.z); H.motion(0); } else H.motion(dt, this.v, this.kappa);
    H.apply(R);
    R.aim(this.groundFn, ps.x, ps.z, this.heading);
    if (k >= 1) R.snap(); else R.step(dt);
    ps.y = R.y - this.sinkY; this.pitch = R.pitch; this.roll = R.roll;
    this.root.rotation.set(this.pitch, this.heading, this.roll, 'YXZ');
    if (this.contacts) this.feelGround(k >= 1 ? 1 : Math.min(1, (this.dt || 1 / 60) * 12));
  }

  // Every wheel, axle and track reaches for the sand under it on its own: a wheel drops into a dip or tucks up over a
  // bump, an axle rocks side to side over a ridge (as a real loader's rear axle swings), tyres sink into wet sand and
  // drag the whole machine a little lower, and a track's bottom run sags into hollows between its rollers.
  feelGround(k) {
    const root = this.root, sand = this.sand, v = _fg;
    root.updateMatrix();
    let sink = 0, n = 0;
    for (const c of this.contacts) {
      const nd = c.node, ends = c.xs || ZERO_END;
      let d0 = 0, d1 = 0;
      for (let e = 0; e < ends.length; e++) {
        v.set(c.px + ends[e] + c.hub[0], c.py + c.hub[1], c.pz + c.hub[2]);
        for (let o = nd.parent; o && o !== root; o = o.parent) v.applyMatrix4(o.matrix);
        v.applyMatrix4(root.matrix);
        const inside = sand.inside(v.x, v.z);
        const g = inside ? sand.heightAt(v.x, v.z) : 0;
        // soft ground gives under a tyre, more under a heavy machine or a full load, most in a puddle (slurry)
        const sk = inside ? this.heft.sinkAt(c.r, sand.sample(sand.w, v.x, v.z)) : 0;
        sink += sk; n++;
        const d = clamp(g - sk - (v.y - c.r), -0.2, 0.12);
        if (e === 0) d0 = d; else d1 = d;
      }
      const off = ends.length > 1 ? (d0 + d1) / 2 : d0;
      c.off += (off - c.off) * k;
      nd.position.y = c.py + c.off;
      if (ends.length > 1) {
        const roll = clamp(Math.atan2(d0 - d1, ends[0] - ends[1]), -0.22, 0.22);
        c.roll += (roll - c.roll) * k;
        nd.rotation.z = c.roll;
      }
    }
    // tracks (no wheels of their own to feel with) settle a little into soft ground as a whole
    if (n) this.sinkY += (sink / n * 0.7 - this.sinkY) * k * 0.5;
    else this.sinkY += (this.heft.sinkAt(0.4, this.heft.puddle / 8) - this.sinkY) * k * 0.5;
    this.feelTracks(k);
  }
  feelTracks() {}

  // How the ground and the machine's weight change the going (see Heft.traction): uphill is slow and slower still
  // loaded, downhill a touch quicker, firm ground a little quicker, puddles drag tyres more than tracks, a heavy machine
  // pulls away slowly, and when the climb (or pulling away on slippery ground) asks more grip than the ground has, the
  // wheels spin (they turn faster than the machine moves); too steep, and it stops and rolls gently back down.
  feelTraction(dt) {
    const p = this.root.position, sand = this.sand, H = this.heft, R = this.ride;
    H.sense(sand, p.x, p.z);
    const dir = this.reversing ? -1 : 1;
    const climb = -Math.sin(R ? R.gp : this.pitch) * dir;
    H.traction(dt, climb, this.v);
    this.grip = H.go; this.turnGrip = H.turnGo; this.slip = H.slip;
    this.climb += (climb - this.climb) * Math.min(1, dt * 4);
    this.wet = Math.max(H.puddle, sand.inside(p.x, p.z) ? sand.sample(sand.m, p.x, p.z) : 0);
    areaFeel(this, dt);   // the preserve: mud slippery, snow slow, loose sand heavy going for heavy trucks (travel.js)
    if (H.stall > 0.05 && this.drive) this.stuckOnSlope(dt, dir);
  }

  // stuck on a slope too steep for its grip: the wheels (or tracks) spin on the spot throwing grit, and past that it
  // rolls gently back down (never over: the springs cap the tilt)
  stuckOnSlope(dt, dir) {
    const H = this.heft, p = this.root.position, S = this.spec, h = this.heading;
    const fx = Math.sin(h), fz = Math.cos(h), spin = dir * S.speed * dt * H.stall * 0.8;
    this.travel += spin;
    if (S.steer === 'track') this.trackMove(spin * 0.6, 0);
    const f = S.foot;
    if (f && this.particles.spill && Math.random() < H.stall * dt * 6) {
      const side = Math.random() < 0.5 ? 1 : -1, lz = -dir * f.l * 0.9, lx = side * f.w;
      const x = p.x + fx * lz + Math.cos(h) * lx, z = p.z + fz * lz - Math.sin(h) * lx;
      if (this.sand.inside(x, z, 0.2)) this.particles.spill({ x, y: this.ground(x, z) + 0.12, z }, 0, Math.max(0.15, this.wet), 3, 1.6, 2.2, -fx * dir, -fz * dir);
    }
    const back = (H.stall - 0.6) / 0.4;
    if (back <= 0) return;
    const d = -dir * 0.3 * back * dt;
    const [nx, nz] = this.clampXZ(p.x + fx * d, p.z + fz * d);
    if (!this.collides(nx, nz, h, this.drive && this.drive.ignore)) { p.x = nx; p.z = nz; }
  }

  hitPoints() {
    // the root sits straight in the scene, so its own matrix is its world matrix (no need to walk the whole model)
    this.root.updateMatrix();
    for (let i = 0; i < this.hitLocal.length; i++) this.hp[i].copy(this.hitLocal[i]).applyMatrix4(this.root.matrix);
    return this.hp;
  }

  // ======================= commands =======================
  isAwake() { return this.state !== 'asleep' && this.state !== 'sleeping' && !this.parked; }

  tapOnMachine() {
    if (this.parked) return;
    this.idle = 0;
    if (this.state === 'asleep' || this.state === 'sleeping') this.wake();
    else if (this.voice) { this.voice.rev(); this.honk(); }
    this.shake = Math.max(this.shake, 0.4);
  }

  // a soft toot when someone taps the cab (not more than about once a second)
  honk() {
    if (this.parked || !this.voice || !this.isAwake()) return;
    const now = performance.now();
    if (now - (this.honkAt || -9e9) < 1100) return;
    this.honkAt = now;
    this.voice.horn();
  }

  wake() {
    if (this.parked) return;
    if (this.state !== 'asleep' && this.state !== 'sleeping') return;
    this.state = 'waking';
    this.t = 0; this.idle = 0; this.quiet = false; this.puffed = false;
    if (this.voice) this.voice.start();
    this.onWake();
  }

  sleep() {
    if (this.state === 'asleep') return;
    this.dropLoad();
    this.steps.length = 0;
    this.target = null; this.drive = null;
    this.state = 'sleeping';
    this.t = 0;
    if (this.voice) this.voice.stop();
    this.onSleep();
  }

  command(world) {
    if (this.parked) return false;
    if (this.helping) letGo(this);   // the child's own order wins over helping a friend
    const [x, z] = this.clampXZ(world.x, world.z, 0.5);
    const p = new THREE.Vector3(x, this.ground(x, z), z);
    p.order = true;
    this.orders.push(p);
    const taps = this.orders.filter((o) => !o.area);
    if (taps.length > MAX_TAPS) this.orders.splice(this.orders.indexOf(taps[0]), 1);
    this.idle = 0;
    if (this.state === 'asleep' || this.state === 'sleeping') this.wake();
    else if (this.state === 'ready') this.nextOrder();
    else if (!this.target && this.steps[0] && (this.steps[0].aside || this.steps.some((q) => q.trip))) { this.steps.length = 0; this.drive = null; this.v = 0; this.nextOrder(); }   // only moving aside, or on a long drive (travel.js): go now
    return true;
  }

  // a tap on the ground with the machine picked (input.js): just drive there, no job. Jobs come only from painting a
  // patch with the brush (workArea, or the job ring's choice for it). One move waits at a time (a newer tap replaces
  // it), and a move under way turns to the newer spot at once.
  goTo(world) {
    if (this.parked) return false;
    const T = this.fleet.travel;
    if (T && T.driving && T.driving(this)) T.stop(this);   // the preserve: a long drive under way ends here
    if (this.helping) letGo(this);   // the child's own order wins over helping a friend
    if (this.job && this.endJob) this.endJob();
    const [x, z] = this.clampXZ(world.x, world.z, 0.5);
    const p = new THREE.Vector3(x, this.ground(x, z), z);
    p.order = true; p.go = true;
    for (let i = this.orders.length - 1; i >= 0; i--) if (this.orders[i].go) this.orders.splice(i, 1);
    this.idle = 0; this.napAfter = null;
    if (this.state === 'asleep' || this.state === 'sleeping') { this.orders.push(p); this.wake(); return true; }
    if (this.state === 'ready' || this.state === 'waking') { this.orders.push(p); if (this.state === 'ready') this.nextOrder(); return true; }
    if ((this.target && this.target.go) || (!this.target && this.steps[0] && (this.steps[0].aside || this.steps.some((q) => q.trip)))) {
      // on a move already (or only moving aside, or on a long drive): head for the new spot now
      this.steps.length = 0; this.drive = null; this.v = 0; this.reversing = false; this.kt = 0; this.kb = 0; this.kf = 0; this.esc = null;
      if (this.state === 'parking') this.state = 'driving';
      this.target = null;
      this.startOrder(p);
      return true;
    }
    this.orders.push(p);   // busy with a job: it goes there once this part of the job is done
    return true;
  }
  // the steps of a move: drive to the spot (the tools stay as they are; every job ends with them tucked in)
  goPlan(p) { return [{ k: 'drive', x: p.x, z: p.z, tol: 0.5 }]; }

  // a painted Region (or an old outline polygon): plan the machine's job over exactly the painted cells.
  // Paint added while it is still working there joins the area, and only the new (or already worked) part is planned.
  workArea(shape) {
    if (this.parked) return false;
    const reg = Region.from(shape, this.sand.size);
    if (!reg || !reg.count) return false;
    if (this.helping) letGo(this);
    let part = reg;
    if (this.area && !this.area.finished && this.area !== reg) {
      const r2 = reg.inFrameOf(this.area);   // the window may have moved since the area was painted (the preserve)
      part = freshPart(r2, this.area);
      this.area.merge(r2);
    } else this.area = reg;
    this.keepClear = this.area;
    const list = part.count ? this.planArea(part) : [];
    if (list.length && !list.every((o) => o.cells)) part.assign(list);
    for (const o of list) {
      const [x, z] = this.clampXZ(o.x, o.z, 0.5);
      const p = new THREE.Vector3(x, this.ground(x, z), z);
      p.order = true; p.area = true;
      if (o.to) p.to = { x: clamp(o.to.x, -LIM, LIM), z: clamp(o.to.z, -LIM, LIM) };
      if (o.dumpAt) p.dumpAt = { x: clamp(o.dumpAt.x, -LIM, LIM), z: clamp(o.dumpAt.z, -LIM, LIM) };
      if (o.cells) p.cells = o.cells;
      if (o.haul) p.haul = true;
      this.orders.push(p);
    }
    this.idle = 0;
    if (this.state === 'asleep' || this.state === 'sleeping') this.wake();
    else if (this.state === 'ready') this.nextOrder();
    this.afterArea();
    return true;
  }
  // a digger with a painted area and nobody to haul calls a free, empty dump truck to carry the sand away
  afterArea() {
    if (!DIGGERS.includes(this.kind) || this.haulMate || !this.area) return;
    const I = this.area.info();
    const t = recruit(this.fleet, I.cx, I.cz, ['dumptruck'], (m) => m.load < m.capacity * 0.1);
    if (t && t.haulAway) t.haulAway(this);
  }
  // a helper holds still before each scoop until the machine it helps is ready for the load (ends early if let go)
  holdStep(o) {
    return { k: 'anim', dur: 90, fn(k, dt, s) {
      const h = o.help;
      if (this.helping !== h || !h) { this.steps.length = 0; s.t = s.dur; return 0.3; }
      this.idle = 0;
      if (h.readyForLoad && h.readyForLoad(this)) s.t = s.dur;
      return 0.3;
    } };
  }

  // parallel passes across an area (bulldozer, grader, roller, water truck); spots for the others
  planArea(poly) {
    return gridInside(poly, 1.6, 10);
  }
  planPasses(poly, spacing, { ext0 = 0.6, ext1 = 0.6, oneWay = false, cap = 10 } = {}) {
    const I = polyInfo(poly);
    // drive along the long axis; with one-way pushes, push toward the side with more room
    let ax = I.ax, az = I.az;
    if (oneWay) {
      const endA = [I.cx + ax * (I.amax + 2), I.cz + az * (I.amax + 2)], endB = [I.cx + ax * (I.amin - 2), I.cz + az * (I.amin - 2)];
      const roomA = LIM - Math.max(Math.abs(endA[0]), Math.abs(endA[1])), roomB = LIM - Math.max(Math.abs(endB[0]), Math.abs(endB[1]));
      if (roomB > roomA) { ax = -ax; az = -az; }
    }
    const bx = -az, bz = ax;
    let bmin = Infinity, bmax = -Infinity;
    for (const c of poly.list) { const b = (poly.cx(c) - I.cx) * bx + (poly.cz(c) - I.cz) * bz; bmin = Math.min(bmin, b - 0.25); bmax = Math.max(bmax, b + 0.25); }
    const n = clamp(Math.ceil((bmax - bmin) / spacing), 1, cap);
    const out = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
      const o = bmin + (i + 0.5) * (bmax - bmin) / n;
      const qx = I.cx + bx * o, qz = I.cz + bz * o;
      // one pass for every painted stretch along this line (a curvy or broken patch gets several short ones)
      for (const c of poly.runs(qx, qz, ax, az)) {
        if (out.length >= cap + 4) break;
        let s0 = c[0] - ext0, s1 = c[1] + ext1;
        if (s1 - s0 < 2) { const m = (s0 + s1) / 2; s0 = m - 1; s1 = m + 1; }
        let sx = qx + ax * s0, sz = qz + az * s0, ex = qx + ax * s1, ez = qz + az * s1;
        if (!oneWay && k % 2 === 1) { [sx, ex] = [ex, sx]; [sz, ez] = [ez, sz]; }
        out.push({ x: sx, z: sz, to: { x: ex, z: ez } });
        k++;
      }
    }
    if (!out.length) out.push({ x: I.cx - ax, z: I.cz - az, to: { x: I.cx + ax, z: I.cz + az } });
    return out;
  }
  planSpotsWithDump(poly, spacing, cap) {
    const I = polyInfo(poly);
    return gridInside(poly, spacing, cap).map((s) => {
      let dx = s.x - I.cx, dz = s.z - I.cz;
      let d = Math.hypot(dx, dz);
      if (d < 0.3) { dx = I.bx; dz = I.bz; d = 1; }
      dx /= d; dz /= d;
      const c = clipLine(poly, s.x, s.z, dx, dz);
      const t = c ? Math.max(0, c[1]) + 2.0 : 2.5;
      return { x: s.x, z: s.z, dumpAt: { x: s.x + dx * t, z: s.z + dz * t } };
    });
  }

  nextOrder() {
    if (!this.orders.length) { this.keepClear = null; return false; }
    const pos = this.root.position;
    let bi = 0;
    if (this.orders[0].area) {
      let bd = Infinity;
      for (let i = 0; i < this.orders.length; i++) {
        const o = this.orders[i];
        if (!o.area) break;
        const d = Math.hypot(o.x - pos.x, o.z - pos.z) + (this.orderCost ? this.orderCost(o) : 0);   // (feller.js: awkward spots later)
        if (d < bd) { bd = d; bi = i; }
      }
    }
    const [p] = this.orders.splice(bi, 1);
    this.startOrder(p);
    return true;
  }

  startOrder(p) {
    this.napAfter = null;   // a real order: it stays awake for it
    this.target = p;
    this.steps = (p.go ? this.goPlan(p) : this.plan(p)) || [];
    this.state = 'driving';
    this.t = 0;
  }

  plan() { return []; }

  cancelOrders() { this.orders.length = 0; this.keepClear = null; if (this.helping) letGo(this); }
  orderDone() {}

  // the stop sign: forget every order, finish nothing, tidy up (bucket down, arm in) and wait right here
  stopNow() {
    this.cancelOrders(); this.parkWanted = false;
    if (this.state === 'asleep' || this.state === 'sleeping' || this.state === 'waking') return;
    this.dropLoad();
    this.steps.length = 0; this.target = null;
    this.v = 0; this.drive = null; this.reversing = false; this.slow = 1; this.kt = 0; this.kb = 0; this.kf = 0; this.esc = null;
    if (this.state === 'parking') this.state = 'driving';
    this.onStop();
    if (this.steps.length) this.state = 'working'; else this.jobDone();
  }
  onStop() {}

  park() {
    this.parkWanted = true; this.napAfter = null;
    this.cancelOrders();
    if (this.state === 'asleep') { this.parked = true; return; }
    if (this.state === 'ready' || this.state === 'waking' || (this.state === 'driving' && !this.target)) this.startPark();
  }
  unpark() { this.parked = false; this.parkWanted = false; this.napAfter = null; }

  startPark() {
    this.dropLoad();
    this.state = 'parking';
    this.target = null;
    this.steps = [{ k: 'drive', x: this.home.x, z: this.home.z, face: this.home.heading, tol: 0.3 }];
    this.prepareTravel();
  }

  jobDone() {
    const T = this.target;
    if (T && T.cells && this.area) this.area.doneCells(T.cells);   // the paint fades where this part is done
    if (T && !T.go) this.orderDone(T);
    this.target = null; this.drive = null; this.v = 0; this.idle = 0;
    this.reversing = false;
    if (this.state === 'parking') { this.sleep(); return; }
    this.onJobDone(!!(T && T.go));
    if (this.parkWanted) { this.startPark(); return; }
    if (this.orders.length) { this.nextOrder(); return; }
    this.state = 'ready';
    this.keepClear = null;
  }

  // hooks
  onWake() {}
  onSleep() {}
  onJobDone() {}
  dropLoad() {}
  prepareTravel() {}
  animate() {}
  readyTick() {}

  // ======================= steps =======================
  // { k:'drive', x, z, rev, work, tool(dt, v, step), speed, tol, face, ignore }
  // { k:'anim', dur, fn(k, dt, step) }   { k:'call', fn() }   { k:'wait', dur }
  runSteps(dt) {
    for (let guard = 0; guard < 6; guard++) {
      const s = this.steps[0];
      if (!s) { this.jobDone(); return 0.2; }
      if (s.k !== 'call') break;
      this.steps.shift();
      s.fn.call(this);
    }
    const s = this.steps[0];
    if (!s) return 0.2;
    if (this.state !== 'parking') this.state = s.k === 'drive' && !s.work ? 'driving' : 'working';
    s.t = (s.t || 0) + dt;
    let load = 0.35;
    if (s.k === 'drive') {
      this.drive = s;
      if ((s.must || s.goalT) && !s.detour) {
        // getting no nearer the work (boxed in by machines standing round it): after a while stop trying, calmly
        const G = s.goalT || (s.goalT = s.rear ? { x: s.rear.x, z: s.rear.z } : { x: s.x, z: s.z });
        const gd = Math.hypot(this.root.position.x - G.x, this.root.position.z - G.z);
        if (s.bestD === undefined || gd < s.bestD - 0.5) { s.bestD = gd; s.stall = 0; }
        else if ((s.stall = (s.stall || 0) + dt) > 25) s.done = true;
      }
      const r = this.driveStep(dt, s);
      if (s.tool) load = Math.max(load, s.tool.call(this, dt, r, s) || 0.5);
      else load = r ? 0.6 : 0.35;
      if (s.done && !s.arrived && s.must && Math.hypot(this.root.position.x - s.x, this.root.position.z - s.z) > 1.4) {
        // could not get to where the work is (something parked in the way): drop this job rather than work in the wrong spot
        this.steps.length = 0; this.v = 0; this.drive = null; this.reversing = false; this.slow = 1; this.kt = 0; this.kb = 0; this.kf = 0;
        return load;
      }
      if (s.arrived || s.done) { this.steps.shift(); this.v = 0; this.drive = null; this.reversing = false; this.slow = 1; this.kt = 0; this.kb = 0; this.kf = 0; }
    } else if (s.k === 'anim') {
      const k = Math.min(1, s.t / s.dur);
      load = s.fn.call(this, k, dt, s) || 0.45;
      if (s.t >= s.dur) this.steps.shift();
    } else if (s.k === 'wait') {
      if (s.t >= s.dur || (s.until && s.t > 0.5 && s.until.call(this, s))) this.steps.shift();
    } else this.steps.shift();
    return load;
  }

  // ======================= driving =======================
  // moves the machine toward the step's goal; returns the distance moved this frame (signed)
  driveStep(dt, s) {
    const pos = this.root.position, S = this.spec;
    [s.x, s.z] = this.clampXZ(s.x, s.z);
    const dx = s.x - pos.x, dz = s.z - pos.z;
    const dist = Math.hypot(dx, dz);
    const tol = s.tol ?? (S.steer === 'wheel' ? 0.3 : 0.12);
    const speed = (s.speed || S.speed) * (this.slow ?? 1);
    if (s.maxT === undefined) s.maxT = dist / Math.max(0.3, speed * 0.6) * 2.5 + 8;   // room for slow climbs
    this.v = 0; this.turn = 0;
    if (s.t > s.maxT || Math.abs(s.turned || 0) > 5.8) { s.done = true; return 0; }   // out of time, or going round in circles
    if (s.giveWay && s.t > 9) { s.done = true; return 0; }   // pulling over is a short shuffle, never a long drive
    if (s.hold) {
      // waiting in a convoy line (travel.js): standing still, but still pulling over for anyone who asks
      s.t = 0; this.blockT = 0; this._spd = 0;
      const gw = this.giveWay && takeGiveWay(this);
      if (gw && !this.pullAside(gw.from, s) && !gw.asked) passGiveWay(gw.from, this);
      return 0;
    }
    // stuck behind another machine: back off a little, go round it, and give up on this leg after a few tries
    if (s.offPlan) { s.offPlan = false; if (s.route) s.route = null; }   // nudged aside by a bump: plan again from here
    if (this.blockT > 0.4) {
      this.blockT = 0;
      // nosing up to something on purpose (a loader to a truck's side) or backing off to give way: as far as it goes
      if (s.touch || s.giveWay) { s.arrived = true; this.kb = 0; return 0; }
      // a machine standing about with nothing to do (awake, asleep or parked): it is radioed, moves aside, and this
      // one waits for it (while it wakes and drives clear, that wait is not counted as another try)
      if ((s.asks || 0) < 14) {
        const a = askAside(this, this.blocker);
        if (a) { if (a !== 2) s.asks = (s.asks || 0) + 1; s.maxT += 0.5; return 0; }
        s.asks = (s.asks || 0) + 1;
      }
      // nose to nose with a machine on its way somewhere: the lesser claim pulls aside, the other waits a little for it
      const so = (s.standoffs = (s.standoffs || 0) + 1) < 10 ? standoff(this, this.blocker) : 0;
      if (so > 0) { if (this.pullAside(this.blocker, s)) return 0; passGiveWay(this.blocker, this); return 0; }
      if (so < 0) return 0;
      // the spot itself taken (our body there would stand on what stopped us), not just something on the way to it
      const occupied = takenBy(this, this.blocker, s.x, s.z, s.face);
      // a machine only passing over the spot: wait for it (a while) instead of giving the spot up
      if (occupied && !settled(this.blocker) && (s.waits = (s.waits || 0) + 1) < 20) return 0;
      s.blocks = (s.blocks || 0) + 1;
      if (occupied || s.blocks > (s.detour ? 3 : 7)) { s.done = true; this.kb = 0; return 0; }
      if (S.steer === 'wheel') {
        // wriggle free: the short move (ahead or back, straight or on full lock) that is open and gets nearest the goal
        this.esc = this.escape(s);
        if (!this.esc) { s.done = true; return 0; }
        this.kt = 0; this.kf = 1.1;
        // working as it goes but stopped twice: plan a way round instead of steering straight back into it
        if (s.work && s.blocks >= 2) s.workRoute = true;
        // a planned route: plan again from wherever the wriggle leaves us, round whatever was in the way
        if (this.routeWanted(s)) { s.route = null; return 0; }
      }
      if (!s.detour && (s.detours || 0) < 2 && s.blocks >= 2 && this.blocker) {
        s.detours = (s.detours || 0) + 1;
        const w = this.detourPoint(this.blocker, s);
        if (w) { this.steps.unshift({ k: 'drive', x: w[0], z: w[1], detour: true, tol: 0.7, maxT: 9, ignore: s.ignore }); return 0; }
      }
    }

    if (S.steer !== 'wheel') {
      if (dist < tol) {
        if (s.face !== undefined) {
          const e = wrapAngle(s.face - this.heading);
          if (Math.abs(e) > 0.04) { this.turnBy(Math.sign(e) * Math.min(Math.abs(e), dt * S.turnRate), s); return 0; }
        }
        s.arrived = true; return 0;
      }
      let want = Math.atan2(dx, dz), dir = 1;
      if (s.rev) { want += Math.PI; dir = -1; }
      else if (!s.work && dist < 2.5 && Math.abs(wrapAngle(want - this.heading)) > Math.PI * 0.65) { want += Math.PI; dir = -1; }
      const e = wrapAngle(want - this.heading);
      if (Math.abs(e) > 0.12) { this.turnBy(Math.sign(e) * Math.min(Math.abs(e), dt * S.turnRate), s); return 0; }
      const v = Math.min(dist, dt * Math.min(speed, 0.35 + dist * 1.6));
      return this.moveBy(v * dir, e * Math.min(1, dt * 4), s);
    }

    // wheeled: pure pursuit with a turning radius, backing up (with opposite lock) when the goal is too tight
    const R = S.turnR;
    if (this.kf > 0 && this.esc) {
      this.kf -= dt;
      const v = dt * speed * 0.6 * this.esc[0];
      return this.moveBy(v, v * this.esc[1] / R, s, v < 0);
    }
    if (this.routeWanted(s)) {
      const r = this.followRoute(dt, s, speed);
      if (r !== undefined) return r;
    }
    const h = this.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    let gx = dx, gz = dz, line = false;
    if (s.face !== undefined && !s.rev) {
      // must end up facing a set way (a loader lining its bucket up on the tapped spot): follow the line into the goal,
      // chasing a point a little way along it, so the wheels come in straight instead of arriving at an angle
      const ux = Math.sin(s.face), uz = Math.cos(s.face);
      const along = -(dx * ux + dz * uz), lat = -(dx * uz - dz * ux);
      const he = wrapAngle(s.face - h);
      if (along > -0.15 && Math.abs(lat) < 0.35 && Math.abs(he) < 0.22) { s.arrived = true; return 0; }
      if (along > -0.1 || (along > -1.2 && Math.abs(he) > 0.9)) {
        // overshot, or right on top of it facing the wrong way: back off along the line and come in again
        s.redo = (s.redo || 0) + 1; s.maxT += 12;
        if (s.redo > 3) { s.arrived = true; return 0; }
        const back = R * 1.2 + 1.5;
        const [bx, bz] = this.clampXZ(s.x - ux * back, s.z - uz * back);
        this.steps.unshift({ k: 'drive', x: bx, z: bz, rev: true, tol: 0.5, maxT: 10, ignore: s.ignore });
        return 0;
      }
      const ca = along + R * 0.9 + Math.abs(lat) * 0.8;   // the chased point runs on past the goal, so the wheels straighten up on arrival
      gx = s.x + ux * ca - pos.x; gz = s.z + uz * ca - pos.z;
      line = true;
    } else if (dist < tol) { s.arrived = true; return 0; }
    let lz = gx * fx + gz * fz, lx = gx * rx + gz * rz;
    // a backing leg whose goal is well in front (an earlier leg was cut short): just drive to it
    if (s.rev && lz > 1.0 && Math.abs(lx) < lz) s.rev = false;
    const dir = s.rev ? -1 : 1;
    // going forward, steer the rear axle (the turning circles are level with it); backing, the reference point itself
    const pz = s.rev ? 0 : S.pivot || 0;
    if (s.rev) { lz = -lz; lx = -lx; }
    const ax = lx, az = lz - pz;
    const inCircle = 2 * Math.abs(ax) * R > 0.94 * (ax * ax + az * az);   // needs a tighter turn than the steering allows
    if (this.kf > 0 && this.esc) {
      this.kf -= dt;
      const v = dt * speed * 0.6 * this.esc[0];
      return this.moveBy(v, v * this.esc[1] / R, s, v < 0);
    }
    // nearly there and roughly lined up: roll on until level with the goal rather than circling round it
    if (!line && dist < 1.7 && Math.abs(lx) < 0.75 && lz > -0.1 && this.kt <= 0) {
      if (lz < 0.08) { s.arrived = true; return 0; }
      const v = Math.min(lz, dt * Math.min(speed, 0.35 + dist * 1.4));
      return this.moveBy(v * dir, v * clamp(2 * lx / Math.max(2.5, lx * lx + lz * lz), -0.5 / R, 0.5 / R), s);
    }
    const tight = inCircle || (az < 0 && dist < R * 2.2);
    if (this.kt <= 0 && tight && dist > tol * 1.5) this.kt = 2.2;
    if (this.kt > 0) {
      this.kt -= dt;
      if (az > 0.3 && Math.abs(ax) < az * 0.9 && !inCircle) this.kt = 0;
      else {
        const v = dt * speed * 0.7;
        const kap = -Math.sign(ax || 1) / R;
        return this.moveBy(-v * dir, -v * kap, s, true);
      }
    }
    const look = Math.max(ax * ax + az * az, (Math.abs(pz) + 0.9) ** 2, 0.5);
    const kap = az < -0.2 ? Math.sign(ax || 1) / R : clamp(2 * ax / look, -1 / R, 1 / R);
    const v = Math.min(dist, dt * Math.min(speed, 0.35 + dist * 1.4));
    return this.moveBy(v * dir, v * kap, s);
  }

  // rotate in place (crawlers and skid steers)
  turnBy(dh, s) {
    dh *= this.turnGrip;   // turning on the spot: the going counts, pulling away does not
    if (this.collides(this.root.position.x, this.root.position.z, this.heading + dh)) { this.blockT += this.dt; return; }
    this.blockT = 0;
    this.heading = wrapAngle(this.heading + dh);
    this.turn = dh;
    movedNow(this);
    this.travelTurn(dh);
  }

  // move d along the heading (negative = backward) while turning by dh
  moveBy(d, dh, s, backing = false) {
    d *= this.grip; dh *= this.grip;
    // look ahead first (contact.js): slow for whatever is in the way, and give way to a machine with a better claim
    const k = traffic(this, d, dh, this.dt);
    const gw = this.giveWay && takeGiveWay(this);
    if (gw && !(s && s.giveWay)) {
      // face to face with a machine that goes first: pull over beside its way and let it by, then carry on
      this.v = 0; this.turn = 0; this._spd = 0;
      if (this.pullAside(gw.from, s)) return 0;
      // nowhere to pull over to: ask the other to (once), else back off a little and come again
      if (!gw.asked) passGiveWay(gw.from, this);
      else {
        const b = backOff(this, gw.dir);
        if (b) { this.steps.unshift({ k: 'drive', x: b[0], z: b[1], rev: gw.dir > 0, tol: 0.25, maxT: 5, noRoute: true, giveWay: true }); if (s) s.route = null; }
      }
      return 0;
    }
    // never into a swinging excavator's reach: stop at the edge until it holds its swing (foreman.js)
    if (k <= 0 || (this.fleet.foreman && this.fleet.foreman.swingGate(this, d, dh) <= 0)) {
      this.v = 0; this.turn = 0; this._spd = 0;
      return 0;
    }
    d *= k; dh *= k;
    const pos = this.root.position;
    const nh = this.heading + dh;
    // the rear axle follows its own track (no swinging out of the tail); crawlers and articulated machines pivot mid-way
    const pz = d > 0 ? this.spec.pivot || 0 : 0, mh = this.heading + dh / 2;   // (backing pivots mid-way: it keeps the steering simple)
    let nx = pos.x + Math.sin(this.heading) * pz + Math.sin(mh) * d - Math.sin(nh) * pz;
    let nz = pos.z + Math.cos(this.heading) * pz + Math.cos(mh) * d - Math.cos(nh) * pz;
    [nx, nz] = this.clampXZ(nx, nz);
    this.lastTry = d;
    if (this.collides(nx, nz, nh)) {
      // stopped by something: a soft bump if it came in at a fair speed (contact.js), then the blocked logic takes over
      if (this.blockT === 0) bump(this, this.blocker, this._spd);
      this.blockT += this.dt; this.v = 0; this._spd = 0;
      return 0;
    }
    this.blockT = 0; this.blocker = null;
    if (s) s.turned = (s.turned || 0) + dh;
    const moved = Math.hypot(nx - pos.x, nz - pos.z) * Math.sign(d);
    this._spd = Math.abs(moved) / (this.dt || 1 / 60);
    movedNow(this);
    pos.x = nx; pos.z = nz;
    this.heading = wrapAngle(nh);
    this.v = moved;
    this.turn = dh;
    this.reversing = d < 0;
    if (Math.abs(moved) > 1e-5) this.kappa = dh / moved;
    this.travel += moved * (1 + this.slip * 1.5);   // spinning wheels turn faster than the machine goes
    this.trackMove(moved, dh);
    this.afterMove(Math.abs(moved), backing);
    return moved;
  }

  // giving way to o (contact.js sideStep): pull over beside its way, wait there until it has gone by (or a while),
  // then carry on with the step `s`, planned afresh from wherever this leaves us
  pullAside(o, s) {
    const q = o && sideStep(this, o);
    if (!q) return false;
    this.steps.unshift(
      { k: 'drive', x: q[0], z: q[1], tol: 0.3, maxT: 10, giveWay: true },
      { k: 'wait', dur: 9, until() { return clearOf(this, o, q[2], q[3]); } });
    if (s && s.k === 'drive') { s.route = null; s.search = null; s.bestD = undefined; s.stall = 0; s.blocks = 0; }
    this.kt = 0; this.kf = 0;
    return true;
  }
  // standing about with nothing to do and in o's way: move aside for it (contact.js askAside, o radios first). Asleep
  // (or parked) it wakes up for it, drives clear and dozes off again there a moment later, unless an order comes first
  // (this.napAfter remembers it was asleep, and whether it was parked).
  makeWay(o) {
    const dozing = this.state === 'asleep' || this.state === 'sleeping';
    if (this.target || this.steps.length || this.orders.length || this.job || this.helping || this.atHelper || this.pendingArea) return false;
    if (!dozing && this.state !== 'ready') return false;
    if (!dozing && this.parkWanted && !this.napAfter) return false;   // on its way home to park
    if (this.fleet.travel && this.fleet.travel.driving && this.fleet.travel.driving(this)) return false;
    const q = sideStep(this, o, true);
    if (!q) return false;
    this.steps = [{ k: 'drive', x: q[0], z: q[1], rev: !!q[4], tol: 0.5, maxT: 12, giveWay: true, aside: true }];
    this._asideFrom = o;   // contact.js blocked: it may graze o a little while it gets out of o's way
    this.idle = 0; this.t = 0;
    if (dozing) {
      if (!this.napAfter) this.napAfter = { parked: this.parked, parkWanted: this.parkWanted };
      this.parked = false; this.parkWanted = false;
      this.wake();
    } else this.state = 'driving';
    return true;
  }
  // still getting out of the way (waking for it, or driving aside): contact.js lets the one that asked wait for it
  makingWay() { return !!(this.steps[0] && this.steps[0].aside) && (this.state === 'waking' || this.state === 'driving'); }
  // back to sleep where it moved aside to (parked again if it was parked)
  napAgain() {
    const n = this.napAfter;
    this.napAfter = null;
    if (!n) return;
    this.parkWanted = n.parkWanted;
    this.sleep();
  }

  // footprint test against every other machine, the crane's footing and the big props (contact.js): a move may not
  // press deeper in; turning on the spot beside something and moves that ease off always may. Bodies never pass
  // through each other, so `ignore` (kept for callers) no longer lets one machine drive into another.
  collides(nx, nz, nh) {
    return blocked(this, nx, nz, nh);
  }

  // wheeled drives to a spot plan a route first (forward and reverse arcs, three-point turns), then drive it
  routeWanted(s) {
    if (this.spec.steer !== 'wheel' || s.noRoute || s.routeDone || s.detour || (s.rev && !s.rear)) return false;
    if (s.work && s.workRoute === undefined) {
      // working as it goes (rolling, spraying, grading): just steer there, unless the spot is behind or too tight to reach
      const [lx, lz] = this.toLocal(s.x, s.z), R = this.spec.turnR, az = lz - (this.spec.pivot || 0);
      s.workRoute = lz < 0.5 || 2 * Math.abs(lx) * R > 0.94 * (lx * lx + az * az);
    }
    return !s.work || s.workRoute;
  }
  routeGoal(s) {
    if (s.rear) return { rear: s.rear, tol: 0.32 };
    if (s.face !== undefined) {
      // a spot just short of the line into the goal, already lined up; the line-following below brings it in straight
      const st = 1.5, ux = Math.sin(s.face), uz = Math.cos(s.face);
      const [x, z] = this.clampXZ(s.x - ux * st, s.z - uz * st);
      return { x, z, face: s.face, tol: 0.4 };
    }
    return { x: s.x, z: s.z, tol: Math.max(0.3, s.tol ?? 0.3) };
  }
  followRoute(dt, s, speed) {
    const pos = this.root.position;
    if (!s.route && s.search) {
      // still thinking it over (a long plan runs a slice per frame): stand still meanwhile
      const r = s.search.next();
      if (!r.done) return 0;
      s.search = null;
      return this.takeRoute(s, r.value, speed);
    }
    if (!s.route) {
      s.routeTries = (s.routeTries || 0) + 1;
      if (s.routeTries > 5) { s.noRoute = true; return s.rear ? this.rearFallback(s) : undefined; }
      const goal = this.routeGoal(s);
      if (s.rear) {
        const h = this.heading, r = s.rear;
        if (Math.hypot(pos.x - Math.sin(h) * r.reach - r.x, pos.z - Math.cos(h) * r.reach - r.z) < 0.45) { s.arrived = true; return 0; }
      } else if (Math.hypot(pos.x - goal.x, pos.z - goal.z) < goal.tol && (goal.face === undefined || Math.abs(wrapAngle(goal.face - this.heading)) < 0.3)) {
        s.routeDone = true; return undefined;
      }
      s.search = routeSearch(this, goal, { lim: LIM, ignore: s.ignore, partial: true });
      const r = s.search.next();
      if (!r.done) { s.maxT = (s.maxT || 0) + 1; return 0; }
      s.search = null;
      const out = this.takeRoute(s, r.value, speed);
      if (out !== 0 || !s.route) return out;
    }
    const rt = s.route, mv = rt[s.ri];
    if (!mv) {
      s.route = null;
      if (s.rear) {
        const h = this.heading, r = s.rear;
        const e = Math.hypot(pos.x - Math.sin(h) * r.reach - r.x, pos.z - Math.cos(h) * r.reach - r.z);
        if (e < 0.5 || (s.routeTries || 0) >= 3) { s.arrived = true; return 0; }
        return 0;   // not quite there (part of the way, or pushed off line): plan again from here
      }
      if (rt.found || (s.routeTries || 0) >= 3) s.routeDone = true;
      return s.routeDone ? undefined : 0;
    }
    const dir = Math.sign(mv.d), rem = Math.abs(mv.d) - s.rd;
    // ease off toward a change of direction or the end
    let runLeft = rem;
    for (let j = s.ri + 1; j < rt.length && Math.sign(rt[j].d) === dir; j++) runLeft += Math.abs(rt[j].d);
    const v = Math.min(rem, dt * Math.min(speed * (dir < 0 ? 0.75 : 1), 0.3 + runLeft * 1.3));
    const moved = this.moveBy(dir * v, dir * v * mv.k, s, dir < 0);
    if (moved === 0 && v > 1e-6) return 0;   // something in the way: the blocked logic above deals with it
    s.rd += v * this.grip;
    if (s.rd >= Math.abs(mv.d) - 1e-4) {
      s.ri++; s.rd = 0;
      // pushed off the plan (a bump, the edge, grip): plan again from here
      if (Math.hypot(pos.x - mv.x, pos.z - mv.z) > 0.45 || Math.abs(wrapAngle(mv.h - this.heading)) > 0.3) s.route = null;
    }
    return moved;
  }
  takeRoute(s, route, speed) {
    if (!route) { s.noRoute = true; return s.rear ? this.rearFallback(s) : undefined; }
    s.route = route; s.ri = 0; s.rd = 0; s.turned = 0;
    let len = 0;
    for (const mv of route) len += Math.abs(mv.d);
    // pulling over the long way round (boxed in): rather stay put and wait
    if (s.giveWay && len > 8) { s.route = null; s.done = true; return 0; }
    s.maxT = Math.max(s.maxT || 0, s.t + len / Math.max(0.3, speed * 0.45) + 8);
    if (s.rear && route.found) { const e = route[route.length - 1]; s.x = e.x; s.z = e.z; }
    return 0;
  }
  // no route found: the old way, drive past and back up
  rearFallback(s) {
    const r = s.rear;
    this.steps.shift();
    const { rear, route, ri, rd, routeTries, noRoute, search, t, maxT, turned, k, x, z, rev, tol, must, ...extra } = s;
    this.steps.unshift(...this.approachRearOld({ x: r.x, z: r.z }, r.reach, extra));
    return 0;
  }

  escape(s) {
    const pos = this.root.position, R = this.spec.turnR, len = 0.8;
    let best = null, bs = Infinity;
    for (const d of [1, -1]) for (const k of [0, 1, -1]) {
      const dh = d * len * k / R, mh = this.heading + dh / 2;
      const nx = pos.x + Math.sin(mh) * d * len, nz = pos.z + Math.cos(mh) * d * len;
      if (this.collides(nx, nz, this.heading + dh, s.ignore)) continue;
      const sc = Math.hypot(s.x - nx, s.z - nz) + (d < 0 ? 0.25 : 0) + Math.random() * 0.3;
      if (sc < bs) { bs = sc; best = [d, k]; }
    }
    return best;
  }

  detourPoint(o, s) {
    const pos = this.root.position, op = o.root.position;
    const bx = pos.x - op.x, bz = pos.z - op.z, d = Math.hypot(bx, bz) || 1;
    const off = (o.radius ?? 1.9) + this.radius * 0.8 + 0.8;
    // the leg there must clear the obstacle with our widest part (a low bucket too): when close, the point swings
    // round toward our side until the straight line to it clears; too close for any line to clear, back away first
    let side = 0;
    for (const f of this._feet || []) side = Math.max(side, Math.abs(f[2]) + f[1]);
    const C = (o.radius ?? 1.9) + (side || this.radius * 0.6) + 0.15;
    if (d < C + 0.05) {
      const wx = clamp(pos.x + bx / d * 1.8, -LIM, LIM), wz = clamp(pos.z + bz / d * 1.8, -LIM, LIM);
      return [wx, wz];
    }
    const a0 = Math.atan2(bx, bz);
    let best = null, bd = Infinity;
    for (const sd of [1, -1]) {
      let wx = 0, wz = 0;
      for (let th = Math.PI / 2; th > 0.2; th -= 0.15) {
        const a = a0 + sd * th;
        wx = op.x + Math.sin(a) * off; wz = op.z + Math.cos(a) * off;
        const lx = wx - pos.x, lz = wz - pos.z, t = clamp(-(bx * lx + bz * lz) / (lx * lx + lz * lz || 1), 0, 1);
        if (Math.hypot(bx + lx * t, bz + lz * t) >= C) break;
      }
      if (Math.abs(wx) > LIM || Math.abs(wz) > LIM) continue;
      let c = Math.hypot(wx - pos.x, wz - pos.z) + Math.hypot(s.x - wx, s.z - wz);
      if (overlapAt(this, wx, wz, Math.atan2(wx - pos.x, wz - pos.z), 0.1) > 0) c += 40;   // that side is taken too
      if (c < bd) { bd = c; best = [wx, wz]; }
    }
    return best;
  }

  travelTurn(dh) {
    const w = this.spec.foot.w;
    this.trackMove(0, dh);
    this.afterMove(Math.abs(dh) * w, false);
  }
  trackMove() {}

  // heavy tyres on soft ground cut ruts along the rear wheel lines (the rear wheels carry the load): grooves with the
  // sand pushed up beside them, deeper the heavier the machine and the softer the ground (none on firm ground)
  cutRuts(dist, pr) {
    if ((this.rutAcc += dist) < 0.3) return;
    this.rutAcc = 0;
    if (!this.rutLine) {
      let zr = 0, xr = 0;
      for (const [x, z] of pr.at) { zr = Math.min(zr, z); xr = Math.max(xr, Math.abs(x)); }
      this.rutLine = { z: zr, x: xr, r: pr.w * 0.5 };
    }
    const L = this.rutLine, p = this.root.position, h = this.heading, depth = this.heft.rutDepth;
    const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h) * L.x, rz = -Math.sin(h) * L.x;
    const cx = p.x + fx * L.z, cz = p.z + fz * L.z, o = this.rutAt || (this.rutAt = [0, 0, 0, 0, 0]);
    if (o[4] && depth >= 0.004) {
      rut(this.sand, o[0], o[1], cx + rx, cz + rz, L.r, depth);
      rut(this.sand, o[2], o[3], cx - rx, cz - rz, L.r, depth);
    }
    o[0] = cx + rx; o[1] = cz + rz; o[2] = cx - rx; o[3] = cz - rz; o[4] = 1;
  }

  // prints, pressed sand and a little dust after any movement
  afterMove(dist, backing) {
    const S = this.spec, p = this.root.position, h = this.heading;
    const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    this.printAcc += dist;
    const pr = S.prints, H = this.heft;
    if (pr && this.terrain) {
      const a = pr.a * H.mark;   // heavier, softer: deeper, darker prints
      while (this.printAcc > pr.pitch) {
        this.printAcc -= pr.pitch;
        for (const [px, pz] of pr.at) {
          const x = p.x + fx * pz + rx * px, z = p.z + fz * pz + rz * px;
          if (this.sand.inside(x, z, 0.2)) this.terrain.stamp(x, z, h, pr.w, pr.l, a);
        }
      }
    } else if (this.printAcc > 1) this.printAcc = 0;
    // tracks and tyres press the sand a little (volume kept, height evened)
    this.pressAcc += dist;
    if (S.press && this.pressAcc > 0.12) {
      this.pressAcc = 0;
      const ks = clamp(0.6 + 0.4 * H.press, 0.5, 1.4);   // a heavy machine presses harder
      for (const [px, pz, hl, hw, st] of S.press) {
        const x = p.x + fx * pz + rx * px, z = p.z + fz * pz + rz * px;
        if (this.sand.inside(x, z, 0.5)) this.sand.flattenRect(x, z, fx, fz, hl, hw, st * ks);
      }
    }
    if (this.heftSpec.ruts && pr) this.cutRuts(dist, pr);
    // spinning tyres or slipping tracks throw a spray of grit (dark wet clods off wet sand) back from the drive wheels
    const f = S.foot;
    if (f && dist > 0 && this.slip > 0.15 && Math.random() < this.slip * dist * 30 && this.particles.spill) {
      const back = this.v < 0 ? 1 : -1, side = Math.random() < 0.5 ? 1 : -1;
      const lz = back * f.l * 0.9, lx = side * f.w;
      const x = p.x + fx * lz + rx * lx, z = p.z + fz * lz + rz * lx;
      if (this.sand.inside(x, z, 0.2)) this.particles.spill({ x, y: this.ground(x, z) + 0.12, z }, 0, Math.max(0.15, this.wet), 2 + ((this.slip * 4) | 0), 1.2 + this.slip * 2, 2.2, fx * back, fz * back);
    }
    // through water: a bow wave, drops flying and sand stirred up (and no dust off wet ground)
    if (f && dist > 0 && wade(this.sand, this.particles, p.x, p.z, h, f.l, f.w, this.v < 0 ? -dist : dist)) return;
    if (dist > 0 && Math.random() < dist * 9) {
      const d = S.dust || [[0, -1]];
      const q = d[(Math.random() * d.length) | 0];
      const dz = this.v < 0 ? -q[1] : q[1];
      const x = p.x + fx * dz + rx * q[0], z = p.z + fz * dz + rz * q[0];
      this.particles.dust({ x, y: this.ground(x, z) + 0.05, z }, 1);
    }
  }

  // ======================= update =======================
  update(dt, time) {
    settle(this.fleet, time, dt);   // once a frame for everyone: bodies that overlap are pushed apart (contact.js)
    if (this.state === 'asleep' && this.quiet) {
      // asleep costs almost nothing; still settle onto the sand if someone digs or piles under it
      this.gcheck = (this.gcheck || 0) - dt;
      if (this.gcheck > 0) return false;
      this.gcheck = 0.5;
      const p = this.root.position, g = this.ground(p.x, p.z);
      if (this.lastG !== undefined && Math.abs(g - this.lastG) < 0.02) return false;
      this.lastG = g;
      this.placeOnGround(1);
      return true;
    }
    dt = Math.min(dt, 0.05);
    this.dt = dt;
    this.t += dt;
    let load = 0;
    switch (this.state) {
      case 'asleep':
        break;
      case 'waking':
        this.shake = Math.max(0, 1 - this.t / 1.1) * (this.t > 0.15 ? 1 : 0);
        if (this.t > 0.3 && !this.puffed) { this.puffed = true; this.puff(8, 0.32); }
        this.lights = Math.min(1, Math.max(0, (this.t - 0.4) * 3));
        load = 0.3;
        if (this.t > 1.9) {
          this.state = 'ready'; this.idle = 0;
          if (this.steps[0] && this.steps[0].aside) { this.state = 'driving'; this.t = 0; }   // woken to make way
          else if (this.parkWanted) this.startPark();
          else if (this.orders.length) this.nextOrder();
        }
        break;
      case 'ready':
        this.idle += dt;
        load = 0.15;
        if (this.orders.length) this.nextOrder();
        else if (this.napAfter) {
          // made way while asleep: dozes off again where it got to, unless something gave it work meanwhile
          if (this.job || this.helping || this.target || this.steps.length) this.napAfter = null;
          else if (this.idle > NAP_AFTER) this.napAgain();
        }
        else {
          this.readyTick(dt);
          if (this.state === 'ready' && this.idle > SLEEP_AFTER) this.sleep();
        }
        break;
      case 'sleeping':
        this.lights = Math.max(0, 1 - this.t / 1.2);
        if (this.t > 2.0) { this.state = 'asleep'; if (this.parkWanted) this.parked = true; }
        break;
      default: // driving, working, parking
        this.feelTraction(dt);
        load = this.runSteps(dt);
        if (Math.abs(this.v) > 0) load = Math.min(1, load + Math.max(0, this.climb) * 0.8 + this.slip * 0.3);   // the engine works harder uphill
        break;
    }
    const running = this.state !== 'asleep' && this.state !== 'sleeping';
    this.rpm += ((running ? load : 0) - this.rpm) * Math.min(1, dt * 2.5);
    const moving = Math.min(1, Math.abs(this.v) / (dt * this.spec.speed + 1e-6) + Math.abs(this.turn) / (dt * 2 + 1e-6) * 0.5);
    if (this.voice) {
      this.voice.setEngine(this.rpm, running);
      this.voice.setWork(running ? this.work : 0);
      this.voice.setMove(running ? moving : 0);
      this.voice.beepReverse(running && this.reversing && Math.abs(this.v) > 0);
    }
    if (!running) this.work = 0;

    this.animate(dt, time);

    // a running diesel shivers; a big shake on start-up
    const sh = (running ? 0.005 : 0) + this.shake * 0.025;
    this.body.position.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0);
    this.body.rotation.z = (Math.random() - 0.5) * sh * 0.4;
    if (this.state !== 'waking') this.shake = Math.max(0, this.shake - dt * 1.5);

    // lamps and beacon
    const L = this.lights;
    this.lensMat.color.setRGB(0.42 + 0.58 * L, 0.41 + 0.55 * L, 0.36 + 0.4 * L);
    for (const sp of this.glowMats) { sp.visible = L > 0.01; sp.material.opacity = 0.5 * L; }
    const beaconBusy = this.beacon.update(dt, time, running ? L : 0);

    if (running && this.state !== 'waking' && Math.random() < dt * (0.8 + this.rpm * 5)) this.puff(1, 0.1 + this.rpm * 0.12);
    // the load and the arms set the springs' pose; while the body still squats, dives or sloshes keep riding
    this.heftPose(dt);
    if (!this.v) this.heft.rest(dt);
    const H = this.heft, sway = this.ride && (H.swaying || H.changed(this.ride));
    if (Math.abs(this.v) > 0 || Math.abs(this.turn) > 0 || this.state === 'waking' || this.state === 'working' || sway || (this.ride && !this.ride.settled())) this.placeOnGround(0.5);
    else if (this.ride && (this.rideT = (this.rideT || 0) - dt) <= 0) {
      // standing still: look every quarter second whether the sand moved under it, and ride down or up if it did
      this.rideT = 0.25;
      const ps = this.root.position;
      this.ride.aim(this.groundFn, ps.x, ps.z, this.heading);
      if (!this.ride.settled()) this.placeOnGround(0.5);
    }
    if (this.state === 'asleep' && !beaconBusy && this.lights <= 0 && this.shake <= 0 && !H.swaying && (!this.ride || this.ride.settled())) this.quiet = true;
    return true;
  }

  // What the load and the arms do on the springs. The load's weight (bucket, bed, drum, tank) makes the machine
  // heavier: slower to pull away and to climb, deeper into soft ground, stiffer and lower on its springs. Where the
  // weight sits tilts it: a full dump bed squats the tail, a full bucket raised high dips the loader's nose, the backhoe
  // leans toward its swung-out hoe (its legs take most of that).
  heftPose(dt) {
    const H = this.heft;
    let fr = this.capacity > 0 ? clamp(this.load / this.capacity, 0, 1) : 0, py = 0, pp = 0, pr = 0;
    switch (this.kind) {
      case 'dumptruck': case 'mixer': {
        // the bed or drum sits over the rear wheels; tipping the bed slides the load further back
        const t = this.kind === 'dumptruck' ? clamp(this.tilt || 0, 0, 1) : 0;
        py = -0.05 * fr; pp = -(0.03 + 0.025 * t) * fr;
        break;
      }
      case 'watertruck': {
        // the tank empties as it sprays and fills back up while it waits
        H.fill = clamp(H.fill + (this.state === 'working' ? -dt / 45 : this.state === 'ready' ? dt / 20 : 0), 0.2, 1);
        fr = H.fill; py = -0.04 * fr; pp = -0.018 * fr;
        break;
      }
      case 'flatbed': case 'logtruck': {
        // rocks and logs on the deck (or the log truck's bunk) weigh the tail down a little
        fr = clamp(this.cargoW || 0, 0, 1); py = -0.04 * fr; pp = -0.022 * fr;
        break;
      }
      case 'loader': case 'skidsteer': {
        const L = this.spec.L, up = clamp(((this.armA ?? L.C[0]) - L.G[0]) / (L.H[0] - L.G[0]), 0, 1.2);
        const s = this.kind === 'loader' ? 1 : 0.8;
        pp = s * (0.008 + 0.04 * fr) * (0.35 + 0.65 * up); py = -0.02 * fr * s;
        break;
      }
      case 'backhoe': {
        const p = this.pose;
        if (!p) break;
        const a = Math.PI + p.swing, k = (0.006 + 0.03 * fr) * clamp(p.r / 2.4, 0.3, 1.3) * (1 - 0.8 * (this.stab || 0));
        pp = k * Math.cos(a); pr = -k * Math.sin(a);
        break;
      }
    }
    H.carry((this.heftSpec.load || 0) * fr);
    H.py = py; H.pp = pp; H.pr = pr;
  }

  puff(n, size) { this.particles.exhaust(this.exhaustTip.getWorldPosition(_w), n, size); }

  // ---------------------------------------------- approach helpers (return step lists)
  // stand so the front faces T with the reference point `reach` ahead of the machine's centre
  approachFront(T, reach, extra = {}) {
    const p = this.root.position;
    let ux = T.x - p.x, uz = T.z - p.z, d = Math.hypot(ux, uz);
    if (d < 0.05) { [ux, uz] = this.fwd(); d = 1; } else { ux /= d; uz /= d; }
    const [cx, cz] = this.clampXZ(T.x - ux * reach, T.z - uz * reach);
    const face = Math.atan2(T.x - cx, T.z - cz);
    const out = [];
    if (this.spec.steer === 'wheel') return [{ k: 'drive', x: cx, z: cz, face, must: true, ...extra }];   // the route plans any backing off
    out.push({ k: 'drive', x: cx, z: cz, face, must: true, ...extra });
    return out;
  }
  // stand so the rear faces T, `reach` behind the centre (trucks, the backhoe): drive past, then back up to it
  approachRear(T, reach, extra = {}) {
    if (this.spec.steer !== 'wheel') return this.approachRearOld(T, reach, extra);
    // planned when the step starts: which way round to come in, where to stop, and the backing in
    const [fx, fz] = this.fwd();
    const [cx, cz] = this.clampXZ(T.x + fx * reach, T.z + fz * reach);
    return [{ k: 'drive', x: cx, z: cz, rear: { x: T.x, z: T.z, reach }, rev: true, tol: 0.3, must: true, ...extra }];
  }
  approachRearOld(T, reach, extra = {}) {
    const p = this.root.position;
    const [lx, lz] = this.toLocal(T.x, T.z);
    if (lz < -reach * 0.6 && Math.abs(lx) < -lz * 0.5) {
      const [fx, fz] = this.fwd();
      const [cx, cz] = this.clampXZ(T.x + fx * reach, T.z + fz * reach);
      return [{ k: 'drive', x: cx, z: cz, rev: true, tol: 0.3, must: true, ...extra }];
    }
    let ux = p.x - T.x, uz = p.z - T.z, d = Math.hypot(ux, uz);
    if (d < 0.05) { const f = this.fwd(); ux = -f[0]; uz = -f[1]; d = 1; } else { ux /= d; uz /= d; }
    // come in from the side with the most room (another machine may be parked on the straight line)
    let best = Infinity, bu = [ux, uz];
    for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.4, -2.4]) {
      const c = Math.cos(a), sn = Math.sin(a);
      const vx = ux * c - uz * sn, vz = ux * sn + uz * c;
      const cost = Math.abs(a) * 1.5 + this.crowd(T.x - vx * (reach + 2.8), T.z - vz * (reach + 2.8), extra.ignore) * 12
        + this.crowd(T.x - vx * reach, T.z - vz * reach, extra.ignore) * 25;
      if (cost < best) { best = cost; bu = [vx, vz]; }
    }
    [ux, uz] = bu;
    let [ax, az] = this.clampXZ(T.x - ux * (reach + 2.8), T.z - uz * (reach + 2.8));
    const [cx, cz] = this.clampXZ(T.x - ux * reach, T.z - uz * reach);
    const tries = extra.tries || 0;
    return [
      { k: 'drive', x: ax, z: az, tol: 0.45, ...extra },
      { k: 'call', fn() {
        const [qx, qz] = this.toLocal(T.x, T.z);
        if (Math.hypot(this.root.position.x - ax, this.root.position.z - az) < 1.2 || qz < -reach * 0.6 || tries >= 2)
          this.steps.unshift({ k: 'drive', x: cx, z: cz, rev: true, tol: 0.3, must: true, ...extra });
        else this.steps.unshift(...this.approachRearOld(T, reach, { ...extra, tries: tries + 1 }));
      } },
    ];
  }
  // how crowded a standing spot is: 0 when free, up to 1 per machine overlapping it, 1 more when off the sand
  crowd(x, z, ignore) {
    let c = 0;
    const [qx, qz] = this.clampXZ(x, z);
    if (Math.hypot(qx - x, qz - z) > 0.3) c += 1;
    for (const o of this.fleet) {
      if (o === this || !o.root || o === ignore) continue;
      const r = (o.radius ?? 1.9) + this.radius * 0.85;
      const d = Math.hypot(o.root.position.x - x, o.root.position.z - z);
      if (d < r) c += 1 - d / r * 0.5;
    }
    return c;
  }
  // drive straight ahead (or back) by d from wherever the machine is when the step starts
  straight(d, extra = {}) {
    return { k: 'call', fn() { const [fx, fz] = this.fwd(); const p = this.root.position; const [x, z] = this.clampXZ(p.x + fx * d, p.z + fz * d); this.steps.unshift({ k: 'drive', x, z, rev: d < 0, tol: 0.2, ...extra }); } };
  }

  // ---------------------------------------------- haulers
  findHauler(maxDist = 10, minRoom = 5) {
    let best = null, bd = maxDist;
    const p = this.root.position;
    for (const o of this.fleet) {
      if (o === this || typeof o.canReceive !== 'function' || !o.canReceive()) continue;
      if (o.capacity - o.load < minRoom) continue;
      const b = o.bedWorld();
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
}

// a hauler near (x,z) that can take sand (for the excavator's dump step)
export function findReceiver(fleet, x, z, reach = 1.4) {
  for (const o of fleet) {
    if (typeof o.canReceive !== 'function' || !o.canReceive()) continue;
    const b = o.bedWorld();
    if (Math.hypot(b.x - x, b.z - z) < reach) return o;
  }
  return null;
}

// ------------------------------------------------------------------ shared rig helpers
// a steerable wheel: outer group (steer, rotation.y) named `name`, inner group (spin, rotation.x)
function steerWheel(root, name, x, r, w, z, sx, rim, opts = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(x, r, z);
  g.userData.contact = { r };
  const spin = new THREE.Group(); spin.name = name + 'Spin'; g.add(spin);
  const b = new CB(); wheel(b, r, w, sx, rim, opts); b.build(spin, { thickness: 0.018 });
  root.add(g);
  return g;
}
// an axle: both wheels in one spinning group named `name`
function axle(root, name, xs, r, w, z, rim, opts = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(0, r, z);
  g.userData.contact = { r, xs: [Math.max(...xs), Math.min(...xs)] };
  const b = new CB();
  for (const x of xs) wheel(b, r, w, Math.sign(x), rim, { ...opts, x });
  b.add(cyl(0.07, Math.abs(xs[0] - xs[xs.length - 1]) - w, 8).rotateZ(Math.PI / 2), DK, 0, 0, 0, 0, 0, 0, false);
  b.build(g, { thickness: 0.018 });
  root.add(g);
  return g;
}
function lampMarker(root, i, [x, y, z], dir = 1, s = 1) {
  const m = marker(root, 'lamp' + i, x, y, z);
  m.userData.dir = dir; m.userData.s = s;
  return m;
}

// ======================================================================================================================
//                                                    Bulldozer
// ======================================================================================================================
const DZ = { TX: 0.8, A: 1.0, R: 0.26, BLADE_Z: 1.75, BW: 2.3, PIV: [0, 0.35, -0.05] };
const DOZER = {
  kind: 'bulldozer', label: 'Bulldozer', action: 'push', steer: 'track', speed: 1.45, turnRate: 1.25,
  radius: 2.05, halfSize: { x: 1.22, y: 2.2, z: 1.95 }, boxOffset: { x: 0, y: 0, z: 0 },
  discs: [[0.8, 1.28], [-0.6, 1.15]], foot: { l: 1.0, w: 0.8 },
  voice: { pitch: 0.78, gain: 0.55, kind: 'tracks' },
  prints: { pitch: 0.22, at: [[0.8, 1.0], [0.8, 0], [0.8, -1.0], [-0.8, 1.0], [-0.8, 0], [-0.8, -1.0]], w: 0.46, l: 0.07, a: 0.26 },
  press: [[0.8, 0, 1.15, 0.24, 0.07], [-0.8, 0, 1.15, 0.24, 0.07]],
  dust: [[0.8, -1.3], [-0.8, -1.3]],
  hits: [[0, 0.9, 0.3], [0, 1.5, -0.5], [0, 0.4, 1.7], [0, 0.6, -1.3]],
};
export class Bulldozer extends Machine {
  static SPEC = DOZER;
  constructor(o) { super(o, DOZER); this.bladeT = 1; this.berm = 0; this.trackOffset = [0, 0]; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    const { TX, A, R, BW } = DZ;
    for (const sx of [-1, 1]) {
      const x = sx * TX;
      b.add(rbox(0.3, 0.3, A * 2 + 0.05, 0.05), Y, x, R, 0);
      for (const z of [-0.66, -0.22, 0.22, 0.66]) b.add(pin(0.095, 0.36), DK, x, 0.17, z);
      for (const z of [-0.4, 0.4]) b.add(pin(0.075, 0.34), DK, x, 2 * R - 0.12, z);
      b.add(box(0.05, 0.12, A * 1.6), DK, x + sx * 0.17, 0.2, 0);
      b.add(box(0.64, 0.05, 2.35), Y, x, 2 * R + 0.1, 0);                         // fender over the track
      b.add(box(0.03, 0.1, 2.35), YD, x + sx * 0.32, 2 * R + 0.07, 0);
      b.add(box(0.1, 0.18, 0.22), DK, x + sx * 0.26, 0.35, -0.05);                 // push-arm trunnion
      // idler (front, static) with spokes
      b.add(pin(0.24, 0.26), DK, x, R, A);
      b.add(pin(0.17, 0.3), BK, x, R, A);
      b.add(pin(0.07, 0.34), ST, x, R, A);
    }
    b.add(rbox(1.05, 0.42, 2.3, 0.06), Y, 0, 0.56, -0.05);                         // main frame
    b.add(box(0.9, 0.08, 1.4), DK, 0, 0.3, 0.4);                                   // belly guard
    b.add(rbox(1.0, 0.5, 1.15, 0.06), Y, 0, 1.0, 0.55);                            // engine hood
    b.add(box(0.92, 0.04, 1.1), YD, 0, 1.26, 0.55);
    b.add(rbox(0.94, 0.54, 0.06, 0.02), DK, 0, 0.98, 1.1);                          // radiator surround
    b.addT(box(0.8, 0.42, 0.02), m.grille, 0, 0.98, 1.135);
    for (const sx of [-1, 1]) b.addT(box(0.02, 0.22, 0.6), m.grille, sx * 0.505, 1.0, 0.5);
    const ex = stack(b, -0.26, 1.25, 0.72, 0.62);
    precleaner(b, 0.28, 1.25, 0.82);
    const l0 = lamp(b, 0.36, 1.33, 1.06), l1 = lamp(b, -0.36, 1.33, 1.06);
    // cab on a deck
    b.add(rbox(1.1, 0.2, 1.1, 0.05), Y, 0, 0.74, -0.5);
    const roofY = cab(b, { y: 0.82, z: -0.5, w: 1.0, h: 1.06, d: 1.0, mirror: 2, lever: true });
    rails(b, [[0.56, 1.05, -0.95], [0.6, 1.5, -0.8], [0.6, 1.5, -0.2], [0.56, 1.05, -0.06]]);
    rails(b, [[-0.56, 1.05, -0.95], [-0.6, 1.5, -0.8], [-0.6, 1.5, -0.2], [-0.56, 1.05, -0.06]]);
    b.add(box(0.26, 0.03, 0.16), DK, 0.66, 0.56, -0.1);
    // fuel tank, stripes and lights at the back
    b.add(rbox(1.0, 0.42, 0.36, 0.06), Y, 0, 0.92, -1.2);
    b.add(cyl(0.05, 0.05, 10), DK, 0.3, 1.15, -1.2);
    b.addT(box(0.9, 0.13, 0.02), m.hazard, 0, 0.88, -1.39);
    for (const sx of [-1, 1]) b.add(box(0.12, 0.08, 0.03), LR, sx * 0.38, 1.04, -1.39, 0, 0, 0, false);
    // rear ripper: brackets, arms, beam and three shanks
    for (const sx of [-1, 1]) {
      b.add(box(0.12, 0.32, 0.26), DK, sx * 0.35, 0.55, -1.3);
      b.add(box(0.1, 0.1, 0.55), Y, sx * 0.35, 0.47, -1.55, 0.45, 0, 0);
    }
    b.add(rbox(0.95, 0.16, 0.18, 0.04), Y, 0, 0.36, -1.8);
    for (const x of [-0.35, 0, 0.35]) {
      b.add(box(0.08, 0.5, 0.12), DK, x, 0.16, -1.84, -0.15, 0, 0);
      b.add(cyl(0.05, 0.14, 6, 0.012).rotateX(-2.4), ST, x, -0.08, -1.8);
    }
    FD.dozerBody(b);
    b.build(root);
    marker(root, 'beaconAt', 0.3, roofY, -0.78);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);

    // sprockets (rear) turn with the tracks
    for (let k = 0; k < 2; k++) {
      const sx = k ? 1 : -1;
      const spr = new THREE.Group(); spr.name = 'spr' + k;
      spr.position.set(sx * TX, R, -A);
      const sp = new CB();
      sp.add(pin(0.24, 0.28), DK);
      sp.add(pin(0.12, 0.32), ST);
      for (let j = 0; j < 10; j++) { const a = j / 10 * TAU; sp.add(box(0.26, 0.07, 0.07), DK, 0, Math.cos(a) * 0.26, Math.sin(a) * 0.26, -a); }
      for (let j = 0; j < 6; j++) { const a = j / 6 * TAU; sp.add(pin(0.022, 0.34), ST, 0, Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0, 0, 0, false); }
      FD.dozerSprocket(sp, sx);
      sp.build(spr, { thickness: 0.014 });
      root.add(spr);
    }

    // the blade on its push arms, pivoting at the track frames
    const blade = new THREE.Group(); blade.name = 'blade';
    blade.position.set(...DZ.PIV);
    const bl = new CB();
    const bz = DZ.BLADE_Z - DZ.PIV[2], by = -DZ.PIV[1];  // cutting edge, relative to the pivot
    for (const sx of [-1, 1]) {
      bl.add(box(0.12, 0.14, 1.7), Y, sx * 1.04, by + 0.3, 0.85, -0.06, 0, 0);
      bl.add(sphere(0.08), DK, sx * 1.0, by + 0.35, bz - 0.15);
    }
    const front = [], back = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, y = by + t * 0.8;
      const c = Math.sin(t * Math.PI) * 0.09;
      front.push([bz + 0.08 - c + t * t * 0.08, y]);
      back.push([bz - 0.02 - c + t * t * 0.06, y]);
    }
    bl.add(profile([...front, ...back.reverse()], BW, 0.012), Y);
    bl.add(box(BW, 0.07, 0.06), ST, 0, by + 0.035, bz + 0.09);                      // cutting edge
    for (const sx of [-1, 1]) bl.add(profile([[bz - 0.12, by], [bz + 0.12, by], [bz + 0.14, by + 0.4], [bz + 0.16, by + 0.8], [bz - 0.06, by + 0.8], [bz - 0.12, by + 0.3]], 0.05), YD, sx * (BW / 2 + 0.02), 0, 0);
    for (let i = 0; i < 5; i++) bl.add(box(0.05, 0.62, 0.12), YD, -0.9 + i * 0.45, by + 0.4, bz - 0.12);
    bl.add(box(BW * 0.9, 0.05, 0.14), Y, 0, by + 0.82, bz + 0.1);                   // spill guard
    bl.add(box(BW * 0.8, 0.1, 0.1), YD, 0, by + 0.25, bz - 0.12);
    bl.add(tube([[0.95, by + 0.35, 0.3], [0.75, by + 0.5, 1.0], [0.55, by + 0.55, bz - 0.15]], 0.035), Y);
    FD.dozerBlade(bl, by, bz, BW);
    bl.build(blade);
    // a rolling log of sand in front of the blade
    const rg = new THREE.CylinderGeometry(1, 1, BW * 0.82, 12, 1).rotateZ(Math.PI / 2);
    const pa = rg.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const k = 0.85 + 0.3 * (0.5 + 0.5 * Math.sin(x * 7.3 + Math.atan2(z, y) * 3));
      pa.setY(i, y * k); pa.setZ(i, z * k);
    }
    rg.computeVertexNormals();
    const roll = new THREE.Mesh(rg, m.sand);
    roll.name = 'roll'; roll.castShadow = true; roll.receiveShadow = true;
    roll.position.set(0, by + 0.1, bz + 0.28);
    roll.visible = false;
    blade.add(roll);
    root.add(blade);
    return root;
  }

  rig() {
    const { TX, A, R } = DZ;
    this.blade = this.part('blade');
    this.sandRoll = this.part('roll');
    this.spr = [this.part('spr0'), this.part('spr1')];
    this.liftRam = new Ram(this.model, 0.065, 0.55, Y, [-0.62, 0.62]);
    this._ra = new THREE.Vector3(0, 1.12, 1.02); this._rb = new THREE.Vector3();
    // track shoes: both sides in one instanced mesh (plus its outline)
    let g = TEMPLATES.get('dozerShoe');
    if (!g) {
      const shoe = new CB();
      shoe.add(box(0.5, 0.065, 0.17), BK);
      shoe.add(box(0.5, 0.05, 0.035), BK, 0, -0.05, 0.03);
      shoe.add(box(0.05, 0.05, 0.1), DK, 0.11, 0.05, 0);
      shoe.add(box(0.05, 0.05, 0.1), DK, -0.11, 0.05, 0);
      g = new THREE.Group();
      shoe.build(g, { thickness: 0.012, shadows: false });
      TEMPLATES.set('dozerShoe', g);
    }
    this.perim = 4 * A + 2 * Math.PI * R;
    this.shoeN = Math.round(this.perim / 0.19);
    this.shoeMeshes = [];
    for (const c of g.children) {
      const im = new THREE.InstancedMesh(c.geometry, c.material, this.shoeN * 2);
      im.castShadow = !(c.material.side === THREE.BackSide);
      im.frustumCulled = false;
      this.model.add(im);
      this.shoeMeshes.push(im);
    }
    this.dummy = new THREE.Object3D();
    this.trackOffset = [0, 0];
    this.sag = [new Float32Array(SAG_N), new Float32Array(SAG_N)];
    this.layoutShoes();
    this.applyBlade();
  }

  feelTracks(k) {
    if (trackSag(this, this.sag, DZ.TX, DZ.A, k)) this.layoutShoes();
  }

  layoutShoes() {
    const d = this.dummy, P = this.perim, { A, R, TX } = DZ;
    for (let t = 0; t < 2; t++) {
      const x = t ? TX : -TX, off = this.trackOffset[t];
      for (let i = 0; i < this.shoeN; i++) {
        let s = ((i / this.shoeN) * P - off) % P;
        if (s < 0) s += P;
        let y, z, ang;
        if (s < 2 * A) { z = A - s; y = 0.035 + sagAt(this.sag[t], z, A); ang = 0; }
        else if (s < 2 * A + Math.PI * R) { const a = (s - 2 * A) / R; z = -A - Math.sin(a) * R; y = R - Math.cos(a) * R + 0.035 * Math.cos(a); ang = -a; }
        else if (s < 4 * A + Math.PI * R) { z = -A + (s - 2 * A - Math.PI * R); y = 2 * R - 0.035; ang = -Math.PI; }
        else { const a = (s - 4 * A - Math.PI * R) / R; z = A + Math.sin(a) * R; y = R + Math.cos(a) * R - 0.035 * Math.cos(a); ang = -Math.PI - a; }
        d.position.set(x, y, z); d.rotation.set(ang, 0, 0); d.updateMatrix();
        for (const im of this.shoeMeshes) im.setMatrixAt(t * this.shoeN + i, d.matrix);
      }
    }
    for (const im of this.shoeMeshes) im.instanceMatrix.needsUpdate = true;
    this.spr[0].rotation.x = this.trackOffset[0] / 0.26;
    this.spr[1].rotation.x = this.trackOffset[1] / 0.26;
  }

  trackMove(moved, dh) {
    this.trackOffset[0] += moved + dh * DZ.TX;
    this.trackOffset[1] += moved - dh * DZ.TX;
    this.layoutShoes();
  }

  applyBlade() {
    const a = -(this.bladeT ?? 1) * 0.3;
    this.blade.rotation.x = a;
    // ram rod end on the blade's back, in the model frame
    const by = -DZ.PIV[1], bz = DZ.BLADE_Z - DZ.PIV[2];
    const ly = by + 0.62, lz = bz - 0.15;
    this._rb.set(0, DZ.PIV[1] + ly * Math.cos(a) - lz * Math.sin(a), DZ.PIV[2] + ly * Math.sin(a) + lz * Math.cos(a));
    this.liftRam.set(this._ra, this._rb);
  }

  bladeTo(target, dur) {
    return { k: 'anim', dur, fn(k, dt, s) { if (s.from === undefined) s.from = this.bladeT; this.bladeT = lerp(s.from, target, ease(k)); this.work = 0.5; return 0.5; } };
  }

  plan(p) {
    const pos = this.root.position;
    let start = null, end;
    if (p.to) { start = p; end = p.to; }
    else {
      let ux = p.x - pos.x, uz = p.z - pos.z;
      const d = Math.hypot(ux, uz);
      if (d < 2) {
        if (d > 0.3) { ux /= d; uz /= d; } else [ux, uz] = this.fwd();
        end = { x: pos.x + ux * 3, z: pos.z + uz * 3 };
      } else {
        ux /= d; uz /= d;
        end = { x: p.x, z: p.z };
        if (d > 11) start = { x: p.x - ux * 10, z: p.z - uz * 10 };
      }
    }
    const steps = [this.bladeTo(1, 0.4)];
    if (start) steps.push({ k: 'drive', x: start.x, z: start.z, face: Math.atan2(end.x - start.x, end.z - start.z), tol: 0.15 });
    steps.push(this.bladeTo(0, 0.6));
    steps.push({ k: 'drive', x: end.x, z: end.z, work: true, tool: this.pushTool, speed: 1.1, tol: 0.15 });
    steps.push(this.bladeTo(1, 0.6));
    steps.push(this.straight(-1.0));
    return steps;
  }

  planArea(poly) { return this.planPasses(poly, DZ.BW * 0.85, { ext0: 0.8, ext1: 1.4, oneWay: true, cap: 10 }); }

  // cut the sand ahead of the blade down to the starting level and carry it on as a berm just ahead of the blade
  pushTool(dt, v, s) {
    if (v <= 1e-4) { this.berm *= 0.97; return 0.6; }
    const { BW, BLADE_Z } = DZ;
    const h = this.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const P = this.local(0, BLADE_Z);
    const px = P.x, pz = P.z;
    if (s.base === undefined) {
      let sum = 0;
      for (let i = 0; i < 5; i++) { const l = (-1 + i * 0.5) * (BW / 2 - 0.2); sum += this.ground(px + rx * l, pz + rz * l); }
      s.base = sum / 5;
    }
    const cutY = Math.max(0.02, s.base - 0.02);
    const cap = 140;
    let got = 0, mw = 0, gk = 0, km = 0;
    const mo = this.mo;
    for (const row of [0.1, 0.4]) for (let i = 0; i < 5; i++) {
      const l = (-1 + i * 0.5) * (BW / 2 - 0.22);
      const x = px + fx * row + rx * l, z = pz + fz * row + rz * l;
      if (!this.sand.inside(x, z, 0.3)) continue;
      const g = this.sand.cutBelow(x, z, 0.32, cutY, cap - got, mo);
      got += g; mw += g * mo.v;
      if (g > gk) { gk = g; km = mo.mat; }   // the berm is the kind of the biggest bite
    }
    if (got > 0) {
      const moist = mw / got;
      const spill = got * 0.1, rest = got - spill;
      for (const sd of [1, -1]) {
        const x = px + rx * sd * (BW / 2 + 0.3) - fx * 0.1, z = pz + rz * sd * (BW / 2 + 0.3) - fz * 0.1;
        this.sand.addMound(clamp(x, -LIM - 1, LIM + 1), clamp(z, -LIM - 1, LIM + 1), 0.32, spill / 2, moist, km);
      }
      for (let i = 0; i < 5; i++) {
        const l = (-1 + i * 0.5) * (BW / 2 - 0.3);
        const x = px + fx * 0.8 + rx * l, z = pz + fz * 0.8 + rz * l;
        this.sand.addMound(clamp(x, -LIM - 1, LIM + 1), clamp(z, -LIM - 1, LIM + 1), 0.48, rest / 5, moist, km);
      }
      if (Math.random() < 0.35) { const sd = Math.random() < 0.5 ? 1 : -1; _w.set(px + rx * sd * BW / 2 + fx * 0.3, this.ground(px, pz) + 0.3, pz + rz * sd * BW / 2 + fz * 0.3); this.particles.trickle(_w, 1); }
      if (Math.random() < dt * 5) { _w.set(px + fx * 0.6, this.ground(px, pz) + 0.1, pz + fz * 0.6); this.particles.dust(_w, 1); }
    }
    this.berm += (got - this.berm) * 0.2;
    this.slow = 1 - 0.55 * clamp(got / cap, 0, 1);
    this.work = clamp(0.3 + got / 25, 0.3, 1);
    return 0.75 + 0.25 * clamp(got / 40, 0, 1);
  }

  onJobDone() { this.slow = 1; this.berm = 0; }
  onSleep() { this.berm = 0; }

  animate(dt) {
    this.applyBlade();
    const show = this.berm > 1.5 && this.bladeT < 0.3;
    this.sandRoll.visible = show;
    if (show) {
      const r = 0.12 + Math.min(0.22, Math.sqrt(this.berm) * 0.03);
      this.sandRoll.scale.set(1, r, r);
      this.sandRoll.position.y = -DZ.PIV[1] + r * 0.9;
      this.sandRoll.position.z = DZ.BLADE_Z - DZ.PIV[2] + 0.12 + r;
      this.sandRoll.rotation.x += Math.max(0, this.v) / r;
    }
  }
}

// ======================================================================================================================
//                                                    Motor grader
// ======================================================================================================================
const GR_A = 0.5, GR_HW = 1.3, GR_Z = 0.45;
const GRADER = {
  kind: 'grader', label: 'Motor Grader', action: 'grade', steer: 'wheel', speed: 1.7, turnR: 3.2, pivot: -1.2,
  radius: 2.4, halfSize: { x: 1.3, y: 2.3, z: 2.42 }, boxOffset: { x: 0, y: 0, z: 0.09 },
  discs: [[1.5, 0.95], [0.35, 1.22], [-1.15, 1.15]], foot: { l: 1.7, w: 0.95 },
  voice: { pitch: 0.95, gain: 0.45, kind: 'diesel' },
  prints: { pitch: 0.16, at: [[0.95, 2.05], [-0.95, 2.05], [0.95, -0.85], [-0.95, -0.85], [0.95, -1.55], [-0.95, -1.55]], w: 0.26, l: 0.06, a: 0.18 },
  press: [[0.95, -1.2, 0.6, 0.14, 0.05], [-0.95, -1.2, 0.6, 0.14, 0.05]],
  dust: [[0.95, -1.9], [-0.95, -1.9]],
  hits: [[0, 1.0, -1.0], [0, 1.5, -0.35], [0, 0.95, 1.3], [0, 0.6, 2.1]],
};
export class MotorGrader extends Machine {
  static SPEC = GRADER;
  constructor(o) { super(o, GRADER); this.bladeT = 1; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    // rear frame with tandem housings and the engine at the back
    b.add(rbox(1.1, 0.45, 1.9, 0.06), Y, 0, 0.8, -1.2);
    for (const sx of [-1, 1]) {
      b.add(rbox(0.16, 0.32, 1.05, 0.04), DK, sx * 0.72, 0.42, -1.2);
      b.add(box(0.42, 0.05, 1.25), Y, sx * 0.95, 0.9, -1.2);                     // fender over the tandems
      b.add(box(0.03, 0.12, 1.25), YD, sx * 1.15, 0.86, -1.2);
    }
    b.add(rbox(1.05, 0.52, 1.0, 0.07), Y, 0, 1.25, -1.6);
    b.addT(box(0.8, 0.36, 0.02), m.grille, 0, 1.22, -2.11);
    for (const sx of [-1, 1]) b.addT(box(0.02, 0.26, 0.6), m.grille, sx * 0.53, 1.24, -1.6);
    b.addT(box(1.0, 0.12, 0.02), m.hazard, 0, 0.82, -2.16);
    for (const sx of [-1, 1]) b.add(box(0.12, 0.08, 0.03), LR, sx * 0.4, 0.98, -2.12, 0, 0, 0, false);
    const ex = stack(b, 0.3, 1.5, -1.75, 0.5);
    precleaner(b, -0.3, 1.5, -1.4);
    // rear ripper
    b.add(box(1.3, 0.12, 0.14), DK, 0, 0.55, -2.2);
    for (const x of [-0.45, -0.15, 0.15, 0.45]) { b.add(box(0.06, 0.4, 0.09), DK, x, 0.36, -2.27); b.add(cyl(0.04, 0.1, 6, 0.01).rotateX(-2.6), ST, x, 0.14, -2.25); }
    // cab
    b.add(rbox(1.15, 0.24, 1.0, 0.05), Y, 0, 0.92, -0.35);
    const roofY = cab(b, { y: 1.02, z: -0.35, w: 1.1, h: 0.94, d: 0.95, mirror: 2 });
    b.add(box(0.25, 0.03, 0.16), DK, 0.66, 0.62, -0.3);
    b.add(box(0.25, 0.03, 0.16), DK, 0.66, 0.86, -0.3);
    // the long arched main frame running out to the front axle
    b.add(profile([[-0.05, 0.85], [0.4, 1.18], [1.25, 1.22], [1.95, 1.02], [2.28, 0.82], [2.28, 0.6], [1.9, 0.78], [1.2, 0.98], [0.45, 0.96], [0.05, 0.68]], 0.34), Y);
    b.add(box(1.7, 0.14, 0.18), DK, 0, 0.42, 2.05);                                // front axle
    for (const sx of [-1, 1]) b.add(box(0.1, 0.32, 0.12), DK, sx * 0.72, 0.55, 2.05, 0, 0, sx * 0.25);
    b.add(rbox(0.7, 0.26, 0.22, 0.05), Y, 0, 0.62, 2.38);                          // push block
    b.add(box(0.85, 0.08, 0.1), DK, 0, 1.0, 2.05);                                  // light bar
    const l0 = lamp(b, 0.32, 1.08, 2.08), l1 = lamp(b, -0.32, 1.08, 2.08);
    // drawbar to the circle, circle, lift cylinders
    for (const sx of [-1, 1]) b.add(tube([[sx * 0.1, 0.7, 1.95], [sx * 0.3, 0.64, 1.2], [sx * 0.48, 0.6, 0.55]], 0.05), Y);
    b.add(torus(0.55, 0.05, 24, 6), DK, 0, 0.6, GR_Z, Math.PI / 2, 0, 0);
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; b.add(box(0.06, 0.05, 0.06), BK, Math.cos(a) * 0.6, 0.6, GR_Z + Math.sin(a) * 0.6, 0, -a, 0, false); }
    for (const sx of [-1, 1]) {
      b.add(cyl(0.06, 0.5, 10), Y, sx * 0.45, 0.98, 0.65, 0, 0, sx * 0.25);
      b.add(cyl(0.032, 0.35, 8), ST, sx * 0.55, 0.7, 0.6, 0, 0, sx * 0.25);
    }
    FD.graderBody(b);
    b.build(root);
    marker(root, 'beaconAt', 0.33, roofY, -0.6);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);

    // the moldboard, turned on the circle
    const blade = new THREE.Group(); blade.name = 'blade';
    blade.position.set(0, 0.02, GR_Z);
    blade.rotation.y = GR_A;
    const bl = new CB();
    const fr = [], bk = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, y = t * 0.5, c = Math.sin(t * Math.PI) * 0.07; fr.push([0.2 - c + t * t * 0.05, y]); bk.push([0.13 - c + t * t * 0.04, y]); }
    bl.add(profile([...fr, ...bk.reverse()], GR_HW * 2, 0.01), Y);
    bl.add(box(GR_HW * 2, 0.05, 0.05), ST, 0, 0.025, 0.21);
    for (const sx of [-1, 1]) bl.add(box(0.04, 0.5, 0.16), YD, sx * GR_HW, 0.25, 0.14);
    for (const x of [-0.4, 0.4]) bl.add(box(0.08, 0.2, 0.1), DK, x, 0.58, 0.08);
    bl.add(box(GR_HW * 1.6, 0.06, 0.06), DK, 0, 0.42, 0.06);
    FD.graderBlade(bl, GR_HW);
    bl.build(blade);
    root.add(blade);

    steerWheel(root, 'wFL', 0.95, 0.4, 0.3, 2.05, 1, Y);
    steerWheel(root, 'wFR', -0.95, 0.4, 0.3, 2.05, -1, Y);
    axle(root, 'wR1', [0.95, -0.95], 0.4, 0.3, -0.85, Y);
    axle(root, 'wR2', [0.95, -0.95], 0.4, 0.3, -1.55, Y);
    return root;
  }

  rig() {
    this.blade = this.part('blade');
    this.wFL = this.part('wFL'); this.wFR = this.part('wFR');
    this.spins = [this.part('wFLSpin'), this.part('wFRSpin'), this.part('wR1'), this.part('wR2')];
  }

  bladeTo(target, dur) {
    return { k: 'anim', dur, fn(k, dt, s) { if (s.from === undefined) s.from = this.bladeT; this.bladeT = lerp(s.from, target, ease(k)); return 0.45; } };
  }

  plan(p) {
    const pos = this.root.position;
    let start = null, end;
    if (p.to) { start = p; end = p.to; }
    else {
      let ux = p.x - pos.x, uz = p.z - pos.z;
      const d = Math.hypot(ux, uz);
      if (d < 3) { [ux, uz] = this.fwd(); end = { x: pos.x + ux * 4, z: pos.z + uz * 4 }; }
      else { ux /= d; uz /= d; end = { x: p.x, z: p.z }; if (d > 12) start = { x: p.x - ux * 10, z: p.z - uz * 10 }; }
    }
    const steps = [this.bladeTo(1, 0.4)];
    if (start) {
      let dx = end.x - start.x, dz = end.z - start.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      // come onto the start of the pass already lined up with it
      steps.push({ k: 'drive', x: start.x, z: start.z, face: Math.atan2(dx, dz), tol: 0.5 });
    }
    steps.push(this.bladeTo(0, 0.6));
    steps.push({ k: 'drive', x: end.x, z: end.z, work: true, tool: this.gradeTool, speed: 1.15, tol: 0.35 });
    steps.push(this.bladeTo(1, 0.5));
    return steps;
  }

  planArea(poly) { return this.planPasses(poly, GR_HW * 2 * Math.cos(GR_A) * 0.85, { ext0: 0.8, ext1: 0.8 }); }

  // level a strip toward its running average height; the extra rolls off the trailing end of the blade
  gradeTool(dt, v, s) {
    if (v <= 1e-4) return 0.6;
    const n = 7, ca = Math.cos(GR_A), sa = Math.sin(GR_A);
    const xs = this._gx || (this._gx = new Float32Array(n)), zs = this._gz || (this._gz = new Float32Array(n)), hs = this._gh || (this._gh = new Float32Array(n));
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const sl = -GR_HW + 0.18 + i * (2 * GR_HW - 0.36) / (n - 1);
      const P = this.local(sl * ca, GR_Z + 0.12 - sl * sa);
      xs[i] = P.x; zs[i] = P.z; hs[i] = this.ground(P.x, P.z);
      mean += hs[i];
    }
    mean /= n;
    if (s.level === undefined) s.level = mean;
    s.level += (mean - s.level) * Math.min(1, dt * 0.7);
    const lvl = s.level, mo = this.mo;
    let got = 0, mw = 0, gk = 0, km = 0;
    for (let i = 0; i < n; i++) {
      if (!this.sand.inside(xs[i], zs[i], 0.3)) continue;
      const g = this.sand.cutBelow(xs[i], zs[i], 0.24, lvl + 0.01, 60 - got, mo);
      got += g; mw += g * mo.v;
      if (g > gk) { gk = g; km = mo.mat; }   // what the blade carries is the kind of the biggest bite
    }
    let avail = got;
    const moist = got > 0 ? mw / got : 0;
    for (let i = 0; i < n && avail > 0; i++) {
      if (hs[i] < lvl - 0.015) {
        const put = Math.min((lvl - hs[i]) * 8, avail * 0.5);
        this.sand.addMound(xs[i], zs[i], 0.24, put, moist, km);
        avail -= put;
      }
    }
    if (avail > 0) {
      const W = this.local(GR_HW * ca + 0.35, GR_Z - GR_HW * sa - 0.15);
      this.sand.addMound(clamp(W.x, -LIM - 1, LIM + 1), clamp(W.z, -LIM - 1, LIM + 1), 0.32, avail, moist, km);
      if (Math.random() < 0.3) { _w.set(W.x, this.ground(W.x, W.z) + 0.25, W.z); this.particles.trickle(_w, 1); }
    }
    this.work = clamp(0.3 + got / 12, 0.3, 1);
    return 0.7 + 0.3 * clamp(got / 20, 0, 1);
  }

  animate(dt) {
    this.blade.position.y = 0.02 + this.bladeT * 0.25;
    const st = clamp(Math.atan(2.9 * this.kappa), -0.5, 0.5);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 5);
    this.wFL.rotation.y = this.wFR.rotation.y = this.steerVis;
    const a = this.travel / 0.4;
    for (const w of this.spins) w.rotation.x = a;
  }
}

// ======================================================================================================================
//                                     Loaders: wheel loader and skid steer share the scoop brain
// ======================================================================================================================
function loaderBucket(b, w, s = 1, teeth = 7) {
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
function loadBlob(parent, s, w) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mats().sand);
  mesh.name = 'loadMesh'; mesh.castShadow = true; mesh.visible = false;
  mesh.position.set(0, -0.1 * s, 0.3 * s);
  mesh.userData.w = w;
  parent.add(mesh);
}

class LoaderBase extends Machine {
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
    if (s.base === undefined) { const c = this.local(0, lz); s.base = this.ground(c.x, c.z); }
    const cutY = Math.max(0.02, s.base - L.depth);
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

// ------------------------------------------------------------------ wheel loader
const WL = {
  kind: 'loader', label: 'Wheel Loader', action: 'scoop', steer: 'wheel', speed: 1.8, turnR: 2.6, capacity: 40,
  radius: 2.6, halfSize: { x: 1.1, y: 2.35, z: 2.62 }, boxOffset: { x: 0, y: 0, z: 0.42 },
  discs: [[0.9, 1.05], [-1.0, 1.1]], foot: { l: 0.9, w: 0.85 },
  voice: { pitch: 0.85, gain: 0.5, kind: 'big' },
  prints: { pitch: 0.17, at: [[0.85, 0.75], [-0.85, 0.75], [0.85, -1.05], [-0.85, -1.05]], w: 0.32, l: 0.07, a: 0.2 },
  dust: [[0.85, -1.4], [-0.85, -1.4]],
  hits: [[0, 1.0, -0.9], [0, 1.6, -0.55], [0, 0.8, 0.6], [0, 0.6, 1.9]],
  L: { pivot: [1.35, 0.25], armL: 1.9, lip: [0.72, -0.42], G: [-0.524, 0], C: [-0.3, 0.55], M: [0.05, 0.5], H: [0.62, 0.5], dumpTilt: -0.95,
    width: 2.0, depth: 0.18, run: 1.8, digSpeed: 0.7, back: 2.0, truck: true, dumpReach: 2.25, blob: 1 },
};
export class WheelLoader extends LoaderBase {
  static SPEC = WL;
  constructor(o) { super(o, WL); }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    // ---- rear frame: cab, engine, counterweight
    const b = new CB();
    b.add(box(0.5, 0.35, 0.3), DK, 0, 0.65, -0.08);                                // hinge
    b.add(rbox(1.1, 0.45, 1.8, 0.06), Y, 0, 0.76, -1.1);
    b.add(rbox(1.1, 0.22, 1.0, 0.05), Y, 0, 0.92, -0.55);
    const roofY = cab(b, { y: 1.02, z: -0.55, w: 1.05, h: 1.0, d: 0.95, mirror: 2 });
    b.add(rbox(1.0, 0.52, 0.9, 0.07), Y, 0, 1.24, -1.45);
    b.add(box(0.9, 0.04, 0.85), YD, 0, 1.51, -1.45);
    b.addT(box(0.72, 0.32, 0.02), m.grille, 0, 1.22, -1.91);
    for (const sx of [-1, 1]) b.addT(box(0.02, 0.24, 0.55), m.grille, sx * 0.505, 1.25, -1.45);
    b.add(rbox(1.25, 0.6, 0.3, 0.08), Y, 0, 0.82, -2.0);                           // counterweight
    b.addT(box(1.1, 0.14, 0.02), m.hazard, 0, 0.94, -2.16);
    for (const sx of [-1, 1]) {
      b.add(box(0.12, 0.08, 0.03), LR, sx * 0.48, 1.15, -2.16, 0, 0, 0, false);
      b.add(box(0.44, 0.05, 0.95), Y, sx * 0.85, 1.02, -1.05);                     // rear fenders
      b.add(box(0.44, 0.22, 0.05), Y, sx * 0.85, 0.92, -0.58, 0.4, 0, 0);
    }
    const ex = stack(b, -0.3, 1.5, -1.3, 0.45);
    precleaner(b, 0.3, 1.5, -1.25);
    ladder(b, 0.6, 0.3, 1.0, -0.15);
    rails(b, [[0.55, 1.1, -1.85], [0.58, 1.6, -1.6], [0.58, 1.6, -1.1]]);
    const l0 = lamp(b, 0.38, roofY + 0.06, -0.04), l1 = lamp(b, -0.38, roofY + 0.06, -0.04);
    FD.loaderBody(b);
    b.build(root);
    marker(root, 'beaconAt', 0, roofY, -0.85);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0); lampMarker(root, 1, l1);
    axle(root, 'wR', [0.85, -0.85], 0.48, 0.36, -1.05, Y);

    // ---- front frame (articulates at the hinge): loader tower, axle, fenders
    const front = new THREE.Group(); front.name = 'front';
    const f = new CB();
    f.add(box(0.5, 0.3, 0.3), DK, 0, 0.62, 0.1);
    f.add(rbox(0.85, 0.4, 1.0, 0.06), Y, 0, 0.62, 0.48);
    f.add(box(1.3, 0.16, 0.22), DK, 0, 0.48, 0.75);
    for (const sx of [-1, 1]) {
      f.add(box(0.12, 0.9, 0.36), Y, sx * 0.5, 0.98, 0.25);                        // tower plates
      f.add(box(0.44, 0.05, 0.8), Y, sx * 0.85, 1.02, 0.75);                       // fenders
      f.add(box(0.44, 0.2, 0.05), Y, sx * 0.85, 0.94, 1.16, -0.5, 0, 0);
      f.add(box(0.1, 0.06, 0.03), AMB, sx * 0.85, 1.06, 1.13, 0, 0, 0, false);
    }
    f.add(pin(0.07, 1.18), ST, 0, 1.35, 0.25);
    f.add(box(0.3, 0.3, 0.3), DK, 0, 1.0, 0.55);                                    // tilt ram mount
    FD.loaderFront(f);
    f.build(front);
    axle(front, 'wF', [0.85, -0.85], 0.48, 0.36, 0.75, Y);
    root.add(front);

    // ---- lift arms with the Z-bar bell crank, and the bucket
    const arms = new THREE.Group(); arms.name = 'arms';
    arms.position.set(0, WL.L.pivot[0], WL.L.pivot[1]);
    const a = new CB();
    const L = WL.L.armL;
    for (const sx of [-1, 1]) a.add(profile([[-0.12, 0.1], [0.5, 0.2], [1.3, 0.1], [L + 0.08, 0.08], [L + 0.08, -0.1], [1.3, -0.14], [0.5, -0.06], [-0.12, -0.1]], 0.14), Y, sx * 0.5, 0, 0);
    a.add(pin(0.075, 1.0), Y, 0, -0.02, 1.0);
    a.add(profile([[0.95, 0.0], [1.0, 0.5], [1.18, 0.5], [1.15, 0.0]], 0.16), DK);    // bell crank
    a.add(box(0.1, 0.08, 0.95), DK, 0, 0.42, 1.55, 0.25, 0, 0);                        // tilt link
    for (const sx of [-1, 1]) a.add(pin(0.06, 0.2), ST, sx * 0.5, 0, L);
    FD.loaderArms(a, 0.5, L, 0.14);
    a.build(arms);
    const bucket = new THREE.Group(); bucket.name = 'bucket';
    bucket.position.set(0, 0, L);
    const bk = new CB();
    loaderBucket(bk, WL.L.width, 1, 7);
    bk.build(bucket);
    loadBlob(bucket, 1, WL.L.width);
    arms.add(bucket);
    front.add(arms);
    return root;
  }

  rigMore() {
    this.front = this.part('front');
    this.wF = this.part('wF'); this.wR = this.part('wR');
    this.liftRam = new Ram(this.front, 0.07, 0.6, Y, [-0.55, 0.55]);
    this.tiltRam = new Ram(this.front, 0.075, 0.55, Y, [0]);
    this._a1 = new THREE.Vector3(0, 0.62, 0.62); this._b1 = new THREE.Vector3();
    this._a2 = new THREE.Vector3(0, 1.05, 0.6); this._b2 = new THREE.Vector3();
  }
  applyRams() {
    const L = this.spec.L, th = -this.armA, c = Math.cos(th), s = Math.sin(th);
    const tr = (y0, z0, out) => out.set(0, L.pivot[0] + y0 * c - z0 * s, L.pivot[1] + y0 * s + z0 * c);
    this.liftRam.set(this._a1, tr(-0.12, 0.85, this._b1));
    this.tiltRam.set(this._a2, tr(0.45, 1.08, this._b2));
  }
  animate(dt) {
    const st = clamp(this.kappa * 1.2, -0.45, 0.45);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 4);
    this.front.rotation.y = this.steerVis;
    const a = this.travel / 0.48;
    this.wF.rotation.x = a; this.wR.rotation.x = a;
    this.applyArms();
  }
}

// ------------------------------------------------------------------ skid steer
const SK = {
  kind: 'skidsteer', label: 'Skid Steer', action: 'scoop', steer: 'skid', speed: 2.4, turnRate: 2.6, capacity: 15,
  radius: 1.3, halfSize: { x: 0.82, y: 1.85, z: 1.15 }, boxOffset: { x: 0, y: 0, z: 0.37 },
  discs: [[0.05, 0.95]], foot: { l: 0.42, w: 0.62 },
  voice: { pitch: 1.35, gain: 0.4, kind: 'small' },
  prints: { pitch: 0.14, at: [[0.62, 0.42], [-0.62, 0.42], [0.62, -0.42], [-0.62, -0.42]], w: 0.2, l: 0.06, a: 0.2 },
  dust: [[0.62, -0.7], [-0.62, -0.7]],
  hits: [[0, 0.8, -0.1], [0, 1.3, 0], [0, 0.5, 1.0]],
  L: { pivot: [1.15, -0.55], armL: 1.55, lip: [0.48, -0.28], G: [-0.58, 0], C: [-0.42, 0.55], M: [0.0, 0.5], H: [0.5, 0.5], dumpTilt: -0.95,
    width: 1.35, depth: 0.12, run: 1.2, digSpeed: 0.9, back: 1.4, truck: false, dumpReach: 1.5, blob: 0.67 },
};
export class SkidSteer extends LoaderBase {
  static SPEC = SK;
  constructor(o) { super(o, SK); }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    b.add(rbox(0.95, 0.45, 1.45, 0.06), Y, 0, 0.48, 0);                            // body tub
    b.add(rbox(0.9, 0.36, 0.5, 0.06), Y, 0, 0.86, -0.5);                            // engine
    b.addT(box(0.7, 0.26, 0.02), m.grille, 0, 0.82, -0.76);
    b.add(box(0.7, 0.06, 0.04), DK, 0, 0.62, -0.75);
    for (const sx of [-1, 1]) {
      b.add(box(0.1, 0.07, 0.03), LR, sx * 0.38, 1.0, -0.76, 0, 0, 0, false);
      b.add(box(0.06, 0.24, 1.2), DK, sx * 0.5, 0.42, 0);                           // chain cases
    }
    // ROPS cage: dark bars, side screens, roof, front door glass
    const cy = 0.7, ch = 0.82, cz = 0.05;
    for (const [px, pz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.add(box(0.07, ch, 0.07), DK, px * 0.38, cy + ch / 2, cz + pz * 0.34);
    for (const sx of [-1, 1]) {
      b.addT(box(0.02, ch * 0.75, 0.6), D.clearGlass(), sx * 0.38, cy + ch * 0.5, cz);
      for (let k = 0; k < 4; k++) b.add(box(0.012, ch * 0.75, 0.012), BK, sx * 0.395, cy + ch * 0.5, cz - 0.24 + k * 0.16, 0, 0, 0, false);
    }
    b.addT(box(0.72, ch * 0.8, 0.02), D.clearGlass(), 0, cy + ch * 0.48, cz + 0.35);
    b.add(rbox(0.86, 0.08, 0.82, 0.03), Y, 0, cy + ch + 0.04, cz);
    b.add(rbox(0.32, 0.34, 0.1, 0.03), BK, 0, cy + 0.3, cz - 0.2);
    b.add(box(0.04, 0.2, 0.04), BK, 0.16, cy + 0.2, cz + 0.12, 0.3, 0, 0, false);
    b.add(box(0.04, 0.2, 0.04), BK, -0.16, cy + 0.2, cz + 0.12, 0.3, 0, 0, false);
    FD.skidBody(b);
    // arm towers at the back
    for (const sx of [-1, 1]) b.add(box(0.12, 0.6, 0.3), Y, sx * 0.55, 0.9, -0.55);
    const ex = stack(b, -0.28, 1.0, -0.62, 0.25, 0.04);
    const l0 = lamp(b, 0.3, cy + ch - 0.06, cz + 0.4, 1, 0.8), l1 = lamp(b, -0.3, cy + ch - 0.06, cz + 0.4, 1, 0.8);
    b.build(root);
    marker(root, 'beaconAt', 0.22, cy + ch + 0.08, cz - 0.22);
    marker(root, 'exhaustAt', ...ex);
    lampMarker(root, 0, l0, 1, 0.8); lampMarker(root, 1, l1, 1, 0.8);
    for (const [n, x, z] of [['wFL', 0.62, 0.42], ['wFR', -0.62, 0.42], ['wRL', 0.62, -0.42], ['wRR', -0.62, -0.42]]) steerWheel(root, n, x, 0.3, 0.22, z, Math.sign(x), DK, { lugs: 12 });

    const arms = new THREE.Group(); arms.name = 'arms';
    arms.position.set(0, SK.L.pivot[0], SK.L.pivot[1]);
    const a = new CB();
    const L = SK.L.armL;
    for (const sx of [-1, 1]) a.add(profile([[-0.1, 0.08], [0.45, 0.22], [1.1, 0.12], [L + 0.06, 0.06], [L + 0.06, -0.08], [1.1, -0.04], [0.45, 0.06], [-0.1, -0.08]], 0.1), Y, sx * 0.6, 0, 0);
    a.add(pin(0.05, 1.3), Y, 0, 0.0, L - 0.15);
    for (const sx of [-1, 1]) a.add(rod(0.045, 0.4), YD, sx * 0.35, 0.18, L - 0.25, -0.35, 0, 0);
    FD.loaderArms(a, 0.6, L, 0.1);
    a.build(arms);
    const bucket = new THREE.Group(); bucket.name = 'bucket';
    bucket.position.set(0, 0, L);
    const bk = new CB();
    loaderBucket(bk, SK.L.width, 0.67, 5);
    bk.build(bucket);
    loadBlob(bucket, 0.67, SK.L.width);
    arms.add(bucket);
    root.add(arms);
    return root;
  }

  rigMore() {
    this.wheels = ['wFL', 'wFR', 'wRL', 'wRR'].map((n) => this.part(n + 'Spin'));
    this.liftRam = new Ram(this.model, 0.05, 0.45, Y, [-0.56, 0.56]);
    this._a1 = new THREE.Vector3(0, 0.55, -0.2); this._b1 = new THREE.Vector3();
    this.side = [0, 0];
  }
  applyRams() {
    const L = this.spec.L, th = -this.armA, c = Math.cos(th), s = Math.sin(th);
    const y0 = -0.06, z0 = 0.75;
    this._b1.set(0, L.pivot[0] + y0 * c - z0 * s, L.pivot[1] + y0 * s + z0 * c);
    this.liftRam.set(this._a1, this._b1);
  }
  trackMove(moved, dh) { this.side[0] += moved + dh * 0.62; this.side[1] += moved - dh * 0.62; }
  animate() {
    const a = this.side[0] / 0.3, b = this.side[1] / 0.3;
    this.wheels[0].rotation.x = this.wheels[2].rotation.x = a;
    this.wheels[1].rotation.x = this.wheels[3].rotation.x = b;
    this.applyArms();
  }
}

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

  planArea(poly) { return gridInside(poly, 1.7, 6); }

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

// ======================================================================================================================
//                                     Trucks: dump truck, cement mixer, water truck
// ======================================================================================================================
const TRUCK_COMMON = {
  steer: 'wheel', turnR: 3.0, pivot: -1.12, radius: 2.45, halfSize: { x: 1.14, y: 2.2, z: 2.33 }, boxOffset: { x: 0, y: 0, z: 0.06 },
  discs: [[1.25, 1.0], [-0.95, 1.12]], foot: { l: 1.4, w: 0.88 },
  prints: { pitch: 0.16, at: [[0.88, 1.35], [-0.88, 1.35], [0.88, -0.75], [-0.88, -0.75], [0.88, -1.5], [-0.88, -1.5]], w: 0.3, l: 0.06, a: 0.2 },
  dust: [[0.88, -1.9], [-0.88, -1.9]],
  hits: [[0, 1.3, 1.5], [0, 1.2, 0.0], [0, 1.2, -1.3]],
};
function truckChassis(b, cabColor = Y) {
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
  return { roofY, l0, l1, ex };
}
function truckWheels(root) {
  steerWheel(root, 'wFL', 0.88, 0.44, 0.32, 1.35, 1, WH);
  steerWheel(root, 'wFR', -0.88, 0.44, 0.32, 1.35, -1, WH);
  axle(root, 'wR1', [0.88, -0.88], 0.44, 0.4, -0.75, WH, { dual: true });
  axle(root, 'wR2', [0.88, -0.88], 0.44, 0.4, -1.5, WH, { dual: true });
}

class TruckBase extends Machine {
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
  canReceive() { return this.capacity > 0 && this.state === 'ready' && !this.parked && this.tilt < 0.02 && this.load < this.capacity - 1; }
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
    this.steps.push({ k: 'drive', x: spot.x, z: spot.z, tol: 0.4 });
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
    const zone = haulAwaySpots(this.sand, this.fleet, dig.area);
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

// ------------------------------------------------------------------ cement mixer
const MIX_CAP = 120;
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
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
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

// ------------------------------------------------------------------ water truck
const WATER = {
  ...TRUCK_COMMON, kind: 'watertruck', label: 'Water Truck', action: 'spray', speed: 1.9, capacity: 0, helps: false,
  halfSize: { x: 1.14, y: 2.45, z: 2.38 }, boxOffset: { x: 0, y: 0, z: 0.02 },
  voice: { pitch: 0.95, gain: 0.45, kind: 'diesel' },
};
const NOZZLES = [-0.66, -0.22, 0.22, 0.66];
export class WaterTruck extends TruckBase {
  static SPEC = WATER;
  constructor(o) { super(o, WATER); this.spraying = 0; this._vel = new THREE.Vector3(); }

  static buildTemplate() {
    const root = new THREE.Group();
    const b = new CB();
    const c = truckChassis(b, Y);
    FD.truck(b, 9);
    // the tank, with white bands, a walkway and a hatch
    b.add(rod(0.72, 2.5, 22).scale(1, 0.86, 1), BL, 0, 1.45, -0.82);
    for (const z of [0.42, -2.07]) b.add(sphere(0.72, 18, 8).scale(1, 0.86, 0.16), BL, 0, 1.45, z);
    for (const z of [-1.7, -0.82, 0.06]) b.add(rod(0.735, 0.1, 22).scale(1, 0.86, 1), WH, 0, 1.45, z, 0, 0, 0, false);
    b.add(box(0.5, 0.04, 2.3), DK, 0, 2.08, -0.82);
    b.add(cyl(0.18, 0.1, 12), DK, 0, 2.13, -0.35);
    rails(b, [[0.28, 2.08, -1.9], [0.28, 2.32, -1.7], [0.28, 2.32, 0.0], [0.28, 2.08, 0.2]], 0.018, ST);
    ladder(b, -0.6, 0.45, 2.05, -2.22, 0.24, ST);
    b.add(box(0.4, 0.35, 0.35), DK, 0.0, 0.62, -1.75);                              // pump
    b.add(tube([[0, 0.62, -1.9], [0, 0.55, -2.1], [0, 0.5, -2.22]], 0.04), DK);
    // rear spray bar with nozzles, and a little front sprayer on the bumper
    b.add(pin(0.04, 1.7), DK, 0, 0.5, -2.25);
    for (const x of NOZZLES) b.add(cyl(0.035, 0.1, 8, 0.02).rotateX(0.7), CH, x, 0.45, -2.3, 0, 0, 0, false);
    b.add(cyl(0.04, 0.16, 8), CH, 0.55, 0.62, 2.3, 1.2, 0, 0, false);
    FD.waterTank(b);
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
    truckWheels(root);
    return root;
  }

  plan(o) {
    return [
      { k: 'drive', x: o.x, z: o.z, work: true, tool: this.sprayTool, speed: 1.3, tol: 0.4 },
      { k: 'anim', dur: 3.5, fn(k, dt, s) { return this.sprayTool(dt, 0, s); } },
    ];
  }
  planArea(poly) { return this.planPasses(poly, 1.7, { ext0: 0.5, ext1: 0.5 }); }

  sprayTool(dt, v, s) {
    this.spraying = 1;
    const FLOW = 9;
    const h = this.heading, fx = Math.sin(h), fz = Math.cos(h);
    for (const sd of [-0.5, 0.5]) {
      const P = this.local(sd, -2.75);
      if (this.sand.inside(P.x, P.z, 0.3)) this.sand.addWater(P.x, P.z, 0.5, FLOW * dt / 2);
    }
    const y = this.root.position.y + 0.45;
    for (const x of NOZZLES) {
      if (Math.random() > 0.75) continue;
      const P = this.local(x, -2.32);
      _w.set(P.x, y, P.z);
      this._vel.set(-fx * 1.1 + Math.cos(h) * x * 0.7, -0.4, -fz * 1.1 - Math.sin(h) * x * 0.7);
      this.particles.water(_w, this._vel, 1);
    }
    if (Math.random() < dt * 6) { const P = this.local((Math.random() - 0.5) * 1.6, -2.8); this.particles.splash({ x: P.x, z: P.z }, 3); }
    this.work = 0.6;
    return 0.65;
  }
  animateMore() { this.spraying = 0; }
}

// ======================================================================================================================
//                                                    Flatbed truck
// ======================================================================================================================
// The tower crane's friend: a long deck of planks behind the cab, on a ram that tilts it back (a tilt tray).
//   tap the sand     an empty deck: when the crane is free and a rock, stick or toy lies in its reach, the flatbed
//                    drives into the jib's reach (if it is not there already), calls the crane over the radio, and the
//                    crane lifts the thing nearest the truck onto the deck. Then the truck drives where it was sent,
//                    backs up, tilts the deck and the load slides off behind it. A deck that already carries something
//                    goes straight there; with nothing to fetch it just drives there.
//   tap the truck    (once it is picked and awake) the crane lifts the nearest thing onto the deck, up to three
//   crane holding something, a tap just beside the deck sets it on the deck (crane.js)
// Things on the deck are extras.js toys in state 'ride' (.on = this truck); this class places them every frame it runs.
const FLAT = {
  ...TRUCK_COMMON, kind: 'flatbed', label: 'Flatbed Truck', action: 'carry', speed: 2.0, capacity: 0, helps: false,
  voice: { pitch: 0.84, gain: 0.45, kind: 'diesel' },
  bed: [0, 1.12, -0.6], PIV: [0, 0.98, -2.12],
};
const DECK_L = 3.06, DECK_W = 2.04, DECK_TOP = 0.12, DECK_TILT = 0.5, DECK_MAX = 3;
const CRANE_R0 = 5, CRANE_R1 = 21;   // how far from the crane the truck may stand to be loaded (the hook reaches 26)
const WOOD = 0xb98250, WOODD = 0xa06a3c;
const _fp = new THREE.Vector3(), _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion();
const AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0);
export class FlatbedTruck extends TruckBase {
  static SPEC = FLAT;
  constructor(o) { super(o, FLAT); }

  static buildTemplate() {
    const root = new THREE.Group();
    const b = new CB();
    const c = truckChassis(b, Y);
    FD.truck(b, 12);
    b.add(box(0.24, 0.16, 0.3), DK, 0, 0.82, -2.06);                                  // deck hinge
    b.add(box(0.3, 0.2, 0.25), DK, 0, 0.55, 0.45);                                    // ram mount
    b.add(box(0.5, 0.12, 0.3), DK, 0, 0.72, 0.85);                                    // deck rest
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
    truckWheels(root);
    // the deck: a steel frame with orange side rails, planks on top, little yellow stake posts and a headboard
    const deck = new THREE.Group(); deck.name = 'deck';
    deck.position.set(...FLAT.PIV);
    const d = new CB();
    const L = DECK_L, W = DECK_W, T = DECK_TOP;
    for (const sx of [-1, 1]) {
      const ax = sx > 0 ? 'x' : '-x';
      d.add(box(0.12, 0.14, L), DK, sx * 0.42, -0.05, L / 2);                         // long beams underneath
      d.add(box(0.08, 0.13, L), OR, sx * (W / 2 - 0.04), T - 0.065, L / 2);            // side rails
      for (const z of [0.35, 1.05, 1.75, 2.45]) d.add(box(0.1, 0.17, 0.1), DK, sx * (W / 2 + 0.02), T - 0.07, z, 0, 0, 0, false);   // stake pockets
      for (const z of [0.7, 1.75, 2.75]) {
        d.add(box(0.07, 0.34, 0.07), Y, sx * (W / 2 - 0.03), T + 0.17, z);            // stake posts
        d.add(box(0.09, 0.03, 0.09), DK, sx * (W / 2 - 0.03), T + 0.35, z, 0, 0, 0, false);
      }
      D.boltLine(d, [sx * (W / 2 + 0.002), T - 0.065, 0.2], [sx * (W / 2 + 0.002), T - 0.065, L - 0.2], 8, ax, 0.8);
      D.number(d, 12, sx * (W / 2 + 0.004), T - 0.06, 1.25, ax, 0.42);
      D.tailLight(d, sx * 0.78, -0.02, -0.012, -1, 0.8);
    }
    for (const z of [0.2, 0.9, 1.6, 2.3]) d.add(box(W * 0.92, 0.08, 0.1), DK, 0, -0.03, z, 0, 0, 0, false);   // cross members
    d.add(box(W, 0.14, 0.08), OR, 0, T - 0.07, 0.04);                                  // rear edge
    D.chevrons(d, W * 0.8, 0.1, 0, T - 0.07, -0.003, '-z');
    // planks, a shade apart so the boards read
    const nb = 7, pw = (W - 0.1) / nb;
    for (let k = 0; k < nb; k++) d.add(box(pw - 0.025, 0.05, L - 0.14), k % 2 ? WOODD : WOOD, -W / 2 + 0.05 + pw * (k + 0.5), T - 0.025, L / 2, 0, 0, 0, false);
    // headboard: a frame with bars, so the cab is safe from a load that slides forward
    const hz = L - 0.05;
    for (const sx of [-1, 1]) d.add(box(0.1, 0.95, 0.1), OR, sx * (W / 2 - 0.08), T + 0.47, hz);
    d.add(box(W - 0.06, 0.1, 0.12), OR, 0, T + 0.94, hz);
    d.add(box(W - 0.1, 0.08, 0.08), OR, 0, T + 0.05, hz);
    for (let k = -3; k <= 3; k++) d.add(box(0.035, 0.85, 0.035), DK, k * 0.25, T + 0.48, hz, 0, 0, 0, false);
    d.add(box(0.5, 0.14, 0.2), DK, 0, T + 0.14, hz - 0.17);                          // winch
    d.add(rod(0.07, 0.4, 12).rotateY(Math.PI / 2), RD, 0, T + 0.14, hz - 0.17, 0, 0, 0, false);
    d.build(deck);
    root.add(deck);
    return root;
  }

  rigMore() {
    this.deck = this.part('deck');
    this.deckRam = new Ram(this.model, 0.1, 0.5, CH);
    this._a = new THREE.Vector3(0, 0.55, 0.45); this._b = new THREE.Vector3();
    this.cargo = []; this.cargoW = 0;
    this.applyDeck();
  }
  applyDeck() {
    const th = -this.tilt, P = FLAT.PIV;
    this.deck.rotation.x = th;
    const y0 = -0.08, z0 = 2.2;
    this._b.set(0, P[1] + y0 * Math.cos(th) - z0 * Math.sin(th), P[2] + y0 * Math.sin(th) + z0 * Math.cos(th));
    this.deckRam.set(this._a, this._b);
  }
  animateMore() { this.applyDeck(); }
  onStop() {
    const t0 = this.tilt;
    if (t0 > 0.01) this.steps.push({ k: 'anim', dur: 1.2, fn(k) { this.tilt = t0 * (1 - ease(k)); return 0.5; } });
  }
  update(dt, time) {
    const r = super.update(dt, time);
    if (r && this.cargo.length) this.placeCargo(Math.min(dt, 0.05));
    return r;
  }

  // ---------- the deck and what rides on it ----------
  // a point on the deck (x across, y up from the hinge, z forward from the rear edge) in the world
  deckPoint(x, y, z, out = _fp) {
    const th = -this.tilt, P = FLAT.PIV, c = Math.cos(th), s = Math.sin(th);
    out.set(P[0] + x, P[1] + y * c - z * s, P[2] + y * s + z * c);
    this.root.updateMatrix();
    return out.applyMatrix4(this.root.matrix);
  }
  // how much of the deck's length a thing takes (sticks and the log lie across it)
  depthOf(t) { return t.spec.floats ? Math.max(0.2, t.spec.h) : t.spec.r * 0.85; }
  // the next free place on the deck, front first (deck z of its middle), or null when the deck is full
  slotFor(t) {
    if (!t || this.cargo.length >= DECK_MAX || t.spec.r > 0.95) return null;
    const r = this.depthOf(t);
    let z = DECK_L - 0.14;
    for (const c of this.cargo) z = Math.min(z, c.z - c.r);
    z -= r;
    return z - r > 0.04 ? z : null;
  }
  // for the crane: where to set this thing down (world x, y of the deck top, z), or null if there is no room for it
  deckSpot(t) {
    if (this.parked || this.tilt > 0.02) return null;
    const z = this.slotFor(t);
    return z === null ? null : this.deckPoint(0, DECK_TOP, z, new THREE.Vector3());
  }
  // the crane lets go of `t` over the deck: it rides from now on (false: no room, or the hook is not over the deck)
  takeProp(t) {
    if (!t || this.parked || this.tilt > 0.02) return false;
    const z = this.slotFor(t);
    if (z === null) return false;
    const P = this.deckPoint(0, DECK_TOP, z);
    if (Math.hypot(P.x - t.x, P.z - t.z) > 1.3) return false;
    const yo = wrapAngle(t.yaw - this.heading);
    t.st = 'ride'; t.on = this; t.vy = 0; t.hop = 0; t.float = false;
    // it turns to lie square across the deck as it settles (a stick fits between the posts)
    this.cargo.push({ t, z, r: this.depthOf(t), yo, goal: Math.abs(yo) < Math.PI / 2 ? 0 : Math.PI, drop: clamp(t.y - P.y, 0, 0.5), v: 0 });
    if (this.particles) this.particles.dust({ x: P.x, y: P.y + 0.05, z: P.z }, t.spec.heavy ? 2 : 1);
    this.shake = Math.max(this.shake, t.spec.heavy ? 0.35 : 0.15);
    this.idle = 0; this.quiet = false;
    this.weigh();
    return true;
  }
  weigh() { let w = 0; for (const c of this.cargo) w += c.t.spec.heavy ? 0.4 : 0.15; this.cargoW = Math.min(1, w); }
  placeCargo(dt) {
    const C = this.cargo;
    this.root.updateMatrix();
    _fq.copy(this.root.quaternion).multiply(_fq2.setFromAxisAngle(AX_X, -this.tilt));
    for (let i = C.length - 1; i >= 0; i--) {
      const c = C[i], t = c.t;
      if (t.st !== 'ride' || t.on !== this) { C.splice(i, 1); this.weigh(); continue; }   // the sand was raked, or a scene took it
      c.yo += wrapAngle(c.goal - c.yo) * Math.min(1, dt * 5);
      c.drop = Math.max(0, c.drop - dt * 2);
      const P = this.deckPoint(0, DECK_TOP + c.drop, c.z);
      t.x = P.x; t.y = P.y; t.z = P.z; t.yaw = this.heading + c.yo;
      t.obj.position.copy(P);
      t.obj.quaternion.copy(_fq).multiply(_fq2.setFromAxisAngle(AX_Y, c.yo));
    }
  }
  // the deck tilted: things slide back and tip off the rear edge (all: whatever is left goes now)
  slide(dt, all = false) {
    for (let i = this.cargo.length - 1; i >= 0; i--) {
      const c = this.cargo[i];
      if (!all) {
        // they start to slide at about 17 degrees, then speed up
        c.v = Math.max(0, c.v + 9.8 * (Math.sin(this.tilt) - 0.3 * Math.cos(this.tilt)) * dt);
        c.z -= c.v * dt;
        if (c.z > -c.r * 0.5) continue;
      }
      this.cargo.splice(i, 1);
      const t = c.t;
      if (t.st !== 'ride' || t.on !== this) continue;
      const [fx, fz] = this.fwd();
      t.st = 'out'; t.on = null; t.hop = 0;
      t.vy = -0.4 - c.v * Math.sin(this.tilt);
      t.x -= fx * 0.3; t.z -= fz * 0.3;
      t.yaw += (Math.random() - 0.5) * 0.5;
    }
    this.weigh();
  }
  tipSteps() {
    return [
      { k: 'anim', dur: 2.2, fn(k, dt) { this.tilt = ease(k) * DECK_TILT; this.slide(dt); this.work = 0.8; return 0.8; } },
      { k: 'anim', dur: 2.4, fn(k, dt, s) { this.slide(dt); this.work = 0.5; if (!this.cargo.length && s.t > 0.4) s.t = s.dur; return 0.6; } },
      { k: 'anim', dur: 1.8, fn(k, dt, s) { if (!s.done) { s.done = true; this.slide(0, true); } this.tilt = (1 - ease(k)) * DECK_TILT; this.work = 0.5; return 0.6; } },
      this.straight(1.6),
    ];
  }

  // ---------- teamwork with the crane ----------
  crane() { return this.fleet.find((m) => m.kind === 'crane' && typeof m.loadOnto === 'function') || null; }
  // the nearest thing lying out on the sand that the crane can reach and the deck can take
  pickFor(cr) {
    const P = cr.props, c = cr.root.position, p = this.root.position;
    if (!P || !P.toys) return null;
    let best = null, bd = Infinity;
    for (const t of P.toys) {
      if (t.st !== 'out' || this.slotFor(t) === null) continue;
      const dc = Math.hypot(t.x - c.x, t.z - c.z);
      if (dc < 3.2 || dc > 25) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
  // where to stand to be loaded: null when the truck is already in the jib's easy reach
  loadSpot(cr) {
    const c = cr.root.position, p = this.root.position;
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1;
    if (d > CRANE_R0 && d < CRANE_R1) return null;
    const r = clamp(d, CRANE_R0 + 2.5, CRANE_R1 - 3);
    return this.clampXZ(c.x + dx / d * r, c.z + dz / d * r, 1.5);
  }
  // steps that call the crane to lift one thing onto the deck and wait for it; null when there is nothing to fetch or
  // the crane is busy (a child's own taps on the crane always come first)
  craneSteps() {
    const cr = this.crane();
    if (!cr || !isFree(cr)) return null;
    const held = cr.holding && cr.holding();
    if (!(held ? this.slotFor(held) !== null : this.pickFor(cr))) return null;
    const out = [], q = this.loadSpot(cr);
    if (q) out.push({ k: 'drive', x: q[0], z: q[1], tol: 0.8 });
    let asked = false, n0 = 0;
    out.push({ k: 'call', fn() {
      // still free, still something to lift (it may have changed on the way over): call it
      if (!isFree(cr)) return;
      const h = cr.holding && cr.holding(), t = h ? null : this.pickFor(cr);
      if (!h && !t) return;
      n0 = this.cargo.length;
      asked = cr.loadOnto(this, t);
      if (asked) greet(this.fleet, this, cr);
    } });
    out.push({ k: 'wait', dur: 75, until() { return !asked || this.cargo.length > n0 || !cr.loadingFor(this); } });
    return out;
  }
  plan(o) {
    const go = () => this.cargo.length
      ? [...this.approachRear(o, 2.9, { must: false }), ...this.tipSteps()]
      : [{ k: 'drive', x: o.x, z: o.z, tol: 0.6 }];
    const steps = this.cargo.length ? null : this.craneSteps();
    if (!steps) return go();
    steps.push({ k: 'call', fn() { this.steps.unshift(...go()); } });   // loaded (or not after all): off where it was sent
    return steps;
  }
  // a painted patch: the load goes to its middle
  planArea(reg) { const I = reg.info(); return [{ x: I.cx, z: I.cz }]; }
  // a tap on the truck itself, once it is picked and awake: the crane loads one more thing onto the deck
  tapOnMachine() {
    const ready = this.state === 'ready' && !this.parked && !this.orders.length;
    super.tapOnMachine();
    if (!ready) return;
    const steps = this.craneSteps();
    if (!steps) return;
    this.steps = steps; this.target = null; this.state = 'working'; this.idle = 0;
  }
  cancelOrders() {
    super.cancelOrders();
    const cr = this.crane();
    if (cr && cr.forget) cr.forget(this);
  }
  dropLoad() { /* what is on the deck stays on the deck */ }
}

// ======================================================================================================================
//                                                    Road roller
// ======================================================================================================================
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
  constructor(o) { super(o, ROLLER); this.rollAcc = 0; }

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

  rig() { this.front = this.part('front'); this.drum = this.part('drum'); this.wR = this.part('wR'); }

  plan(o) {
    const pos = this.root.position;
    let ux = o.x - pos.x, uz = o.z - pos.z;
    const d = Math.hypot(ux, uz);
    const steps = [];
    if (o.to) {
      steps.push({ k: 'drive', x: o.x, z: o.z, tol: 0.5 });
      steps.push({ k: 'drive', x: o.to.x, z: o.to.z, work: true, tool: this.rollTool, tol: 0.35 });
      return steps;
    }
    if (d < 2.5) { [ux, uz] = this.fwd(); steps.push({ k: 'drive', x: pos.x + ux * 3, z: pos.z + uz * 3, work: true, tool: this.rollTool, tol: 0.3 }); }
    else steps.push({ k: 'drive', x: o.x, z: o.z, work: true, tool: this.rollTool, tol: 0.35 });
    steps.push(this.straight(-2.4, { work: true, tool: this.rollTool }));
    steps.push(this.straight(2.4, { work: true, tool: this.rollTool }));
    return steps;
  }
  planArea(poly) { return this.planPasses(poly, 1.6, { ext0: 0.6, ext1: 0.6 }); }

  // the drum evens out and presses down whatever it rolls over, leaving a smooth band
  rollTool(dt, v) {
    const av = Math.abs(v);
    if (av <= 1e-4) return 0.5;
    const h = this.heading, fx = Math.sin(h), fz = Math.cos(h);
    const C = this.local(0, 0.95);
    if (this.sand.inside(C.x, C.z, 0.8)) this.sand.flattenRect(C.x, C.z, fx, fz, 0.32, 0.95, 0.35);
    this.rollAcc += av;
    if (this.terrain && this.rollAcc > 0.1) {
      this.rollAcc = 0;
      if (this.sand.inside(C.x, C.z, 0.8)) this.terrain.stamp(C.x, C.z, h, 1.85, 0.12, 0.05);
    }
    this.work = 0.6;
    return 0.65;
  }

  animate(dt) {
    const st = clamp(this.kappa * 1.1, -0.45, 0.45);
    this.steerVis += (st - this.steerVis) * Math.min(1, dt * 4);
    this.front.rotation.y = this.steerVis;
    this.drum.rotation.x = this.travel / 0.55;
    this.wR.rotation.x = this.travel / 0.5;
  }
}

// ======================================================================================================================
//                              The Nature Preserve machines: log truck, rock breaker, snowplow
// ======================================================================================================================
// All three join the shared Machine API above. They spawn in the preserve (createFleet({ kinds: [...NEW_MACHINES] }));
// the sandbox only gets them with the hidden test address ?newmachines=1.
// The rocks, sticks and logs they work on are the props of extras.js: the preserve sets fleet.props to its own props
// (anything with the same toys list and hold / release / crack); in the sandbox the tower crane's props are found.
const GRN = 0x4e9b47, GRND = 0x3b7c37;
function propsOf(m) {
  const f = m.fleet;
  if (f.props && f.props.toys) return f.props;
  if (f._props && f._props.toys) return f._props;
  const c = f.find((o) => o.props && o.props.toys);
  return c ? c.props : null;
}
// a two-link arm reaching for a point dz ahead and dy up from its foot pin, elbow up: [first link angle, second link
// absolute angle] (out of reach: as near as it goes)
function solve2(dz, dy, L1, L2) {
  let D = Math.hypot(dz, dy);
  const Dmin = Math.abs(L1 - L2) + 0.08, Dmax = L1 + L2 - 0.02;
  const k = D < Dmin ? Dmin / (D || 1) : D > Dmax ? Dmax / D : 1;
  const tz = D > 1e-6 ? dz * k : Dmin, ty = D > 1e-6 ? dy * k : 0;
  D = Math.hypot(tz, ty);
  const base = Math.atan2(ty, tz);
  const c = clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1);
  const a1 = base + Math.acos(c);
  return [a1, Math.atan2(ty - L1 * Math.sin(a1), tz - L1 * Math.cos(a1))];
}
// a pose step for the arm machines: lerp every field of this.pose named in target (angles the short way round)
function poseStep(dur, target, during) {
  return { k: 'anim', dur, fn(k, dt, s) {
    if (!s.from) { s.from = { ...this.pose }; s.to = target.call(this, s) || {}; }
    const e = ease(k), f = s.from, t = s.to, p = this.pose;
    for (const key in t) {
      if (t[key] === undefined || f[key] === undefined) continue;
      p[key] = key === 'slew' || key === 'swing' || key === 'yaw' ? lerpAngle(f[key], t[key], e) : lerp(f[key], t[key], e);
    }
    this.work = 0.6;
    return (during && during.call(this, k, dt, s)) || 0.55;
  } };
}

// ------------------------------------------------------------------ log truck
// A green truck with a log bunk (two bolsters with tall stakes) and a knuckle-boom crane behind the cab. A tap by
// logs or sticks: it parks beside each one, its grapple picks it up and lays it on the bunk (up to five). A tap away
// from any wood (or its job ring's Dump) with a load on: it parks beside that spot and the grapple lays the load down
// there in a neat little fan. Its own grapple does all the lifting (no tower crane needed).
const LT = { COLZ: 0.62, COLY: 1.06, PIVY: 0.72, L1: 1.45, L2: 1.45, HANG: 0.46, BUNK_Y: 0.95, BUNK_Z: -0.85, SIDE: 2.05, NEAR: 3.0 };
const LT_SLOTS = [[-0.46, 0], [0, 0], [0.46, 0], [-0.23, 0.33], [0.23, 0.33]];
const LT_BOLSTERS = [-0.3, -1.4];
const LT_WOOD = ['log', 'stick', 'branch'];
const LOGT = {
  ...TRUCK_COMMON, kind: 'logtruck', label: 'Log Truck', action: 'logs', speed: 2.0, capacity: 0, helps: false,
  halfSize: { x: 1.14, y: 3.0, z: 2.33 },
  voice: { pitch: 0.8, gain: 0.48, kind: 'big' },
  hits: [...TRUCK_COMMON.hits, [0, 2.2, 0.62]],
  bed: [0, 1.1, -0.85],
};
const _lp = new THREE.Vector3();
export class LogTruck extends TruckBase {
  static SPEC = LOGT;
  constructor(o) {
    super(o, LOGT);
    this.pose = this.rest();
    this.applyCrane();
  }
  rest() { return { slew: Math.PI, r: 1.3, y: 0.62, yaw: Math.PI / 2, open: 0.3 }; }

  static buildTemplate() {
    const root = new THREE.Group();
    const b = new CB();
    const c = truckChassis(b, GRN);
    FD.truck(b, 5);
    // the bunk: rails along the frame, two bolsters with tall orange stakes in pockets, little chain hooks
    for (const sx of [-1, 1]) b.add(box(0.1, 0.1, 2.5), DK, sx * 0.62, 0.77, -0.9);
    for (const z of LT_BOLSTERS) {
      b.add(rbox(2.02, 0.14, 0.22, 0.03), GR, 0, 0.88, z);
      for (const sx of [-1, 1]) {
        b.add(box(0.17, 0.24, 0.17), DK, sx * 0.95, 0.9, z, 0, 0, 0, false);
        b.add(rbox(0.1, 1.05, 0.1, 0.03), OR, sx * 0.97, 1.48, z, 0, 0, -sx * 0.05);
        b.add(cyl(0.07, 0.06, 10), DK, sx * 1.0, 2.01, z, 0, 0, -sx * 0.05);
        b.add(torus(0.045, 0.012, 10, 4), CH, sx * 1.04, 0.8, z, 0, Math.PI / 2, 0, false);
        D.stripe(b, sx * 1.025, 1.75, z, 0.1, 'x', 'z');
      }
      D.boltLine(b, [-0.8, 0.95, z + 0.11], [0.8, 0.95, z + 0.11], 5, 'z', 0.8);
    }
    // a low headboard between the crane and the bunk, and a rear bumper beam
    for (const sx of [-1, 1]) b.add(box(0.08, 0.72, 0.08), GRN, sx * 0.85, 1.12, 0.18);
    b.add(box(1.78, 0.08, 0.08), GRN, 0, 1.46, 0.18);
    for (let k = -2; k <= 2; k++) b.add(box(0.03, 0.62, 0.03), DK, k * 0.3, 1.12, 0.18, 0, 0, 0, false);
    // the crane's pedestal with folded outrigger legs
    b.add(rbox(0.72, 0.3, 0.6, 0.05), DK, 0, 0.86, LT.COLZ);
    b.add(cyl(0.3, 0.06, 18), BK, 0, 1.03, LT.COLZ);
    b.add(rbox(2.1, 0.15, 0.18, 0.04), Y, 0, 0.76, LT.COLZ - 0.28);
    for (const sx of [-1, 1]) {
      b.add(rbox(0.13, 0.42, 0.13, 0.03), Y, sx * 1.0, 0.52, LT.COLZ - 0.28);
      b.add(box(0.24, 0.04, 0.24), DK, sx * 1.0, 0.3, LT.COLZ - 0.28);
      b.add(cyl(0.03, 0.3, 8), ST, sx * 0.94, 0.55, LT.COLZ - 0.2, 0, 0, 0, false);
      D.warn(b, sx * 1.07, 0.6, LT.COLZ - 0.28, sx > 0 ? 'x' : '-x', 0.1);
    }
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
    truckWheels(root);

    // the knuckle-boom crane: a turning column, the main boom and the outer boom, and the grapple on its rotator
    const base = new THREE.Group(); base.name = 'kbase';
    base.position.set(0, LT.COLY, LT.COLZ);
    const slew = new THREE.Group(); slew.name = 'kslew';
    const sl = new CB();
    sl.add(cyl(0.24, 0.14, 16), DK, 0, 0.07, 0);
    sl.add(cyl(0.13, LT.PIVY, 14), GRN, 0, LT.PIVY / 2, 0);
    sl.add(rbox(0.3, 0.26, 0.34, 0.05), GRN, 0, LT.PIVY, 0);
    sl.add(pin(0.06, 0.38), ST, 0, LT.PIVY, 0);
    sl.add(box(0.12, 0.14, 0.12), DK, 0, LT.PIVY - 0.42, 0.14);                  // ram lug
    for (const sx of [-1, 1]) sl.add(cyl(0.012, 0.22, 6), BK, sx * 0.08, 0.3, -0.15, 0.3, 0, 0, false);   // two little levers
    D.hose(sl, [[0.1, 0.1, -0.1], [0.14, 0.4, -0.1], [0.1, LT.PIVY - 0.1, -0.05]], 0.018);
    sl.build(slew);
    base.add(slew);
    const boom = new THREE.Group(); boom.name = 'kboom';
    boom.position.set(0, LT.PIVY, 0);
    const bm = new CB();
    bm.add(rbox(0.17, 0.19, LT.L1 + 0.22, 0.04), GRN, 0, 0, LT.L1 / 2);
    bm.add(box(0.12, 0.05, LT.L1 - 0.3), GRND, 0, 0.1, LT.L1 / 2, 0, 0, 0, false);
    bm.add(pin(0.05, 0.26), ST, 0, 0, LT.L1);
    bm.add(box(0.1, 0.12, 0.1), DK, 0, 0.14, 0.35);                             // outer ram lug
    D.hose(bm, [[0.1, 0.05, 0.05], [0.11, 0.08, LT.L1 * 0.5], [0.1, 0.02, LT.L1 - 0.05]], 0.016);
    D.hose(bm, [[-0.1, 0.05, 0.05], [-0.11, 0.08, LT.L1 * 0.5], [-0.1, 0.02, LT.L1 - 0.05]], 0.016);
    D.number(bm, 5, 0.088, 0, LT.L1 * 0.45, 'x', 0.5);
    bm.build(boom);
    slew.add(boom);
    const jib = new THREE.Group(); jib.name = 'kjib';
    jib.position.set(0, 0, LT.L1);
    const jb = new CB();
    jb.add(rbox(0.14, 0.16, LT.L2 - 0.3, 0.035), GRN, 0, 0, (LT.L2 - 0.3) / 2);
    jb.add(box(0.1, 0.11, 0.42), ST, 0, 0, LT.L2 - 0.22);                         // telescope section
    jb.add(box(0.12, 0.13, 0.1), DK, 0, 0.12, -0.16);                            // ram lug behind the knuckle
    jb.add(pin(0.045, 0.2), ST, 0, 0, LT.L2);
    jb.add(rbox(0.16, 0.06, 0.16, 0.02), DK, 0, -0.06, LT.L2);
    D.hose(jb, [[0.08, 0.04, 0.0], [0.08, 0.05, LT.L2 - 0.4]], 0.014);
    jb.build(jib);
    boom.add(jib);
    // the grapple: hung on the outer boom's tip (placed each frame), a rotator, the hub and two curved jaws
    const grab = new THREE.Group(); grab.name = 'kgrab';
    const gb = new CB();
    gb.add(sphere(0.05, 8, 6), DK, 0, 0, 0);
    gb.add(box(0.05, 0.1, 0.05), DK, 0, -0.06, 0);
    gb.add(cyl(0.07, 0.1, 12), BK, 0, -0.12, 0);
    gb.add(rbox(0.36, 0.1, 0.16, 0.03), DK, 0, -0.21, 0);
    for (const sz of [-1, 1]) gb.add(rod(0.03, 0.4, 8).rotateY(Math.PI / 2), ST, 0, -0.22, sz * 0.05, 0, 0, 0, false);
    gb.build(grab);
    for (let k = 0; k < 2; k++) {
      const sz = k ? -1 : 1;
      const j = new THREE.Group(); j.name = 'kjaw' + k;
      j.position.set(0, -0.22, sz * 0.05);
      const jw = new CB();
      for (const tx of [-0.13, 0.13]) jw.add(tube([[tx, 0, 0], [tx, -0.13, sz * 0.17], [tx, -0.3, sz * 0.15], [tx, -0.42, sz * 0.02]], 0.026, 10), Y);
      jw.add(box(0.3, 0.045, 0.045), YD, 0, -0.13, sz * 0.17);
      jw.add(box(0.3, 0.035, 0.035), YD, 0, -0.3, sz * 0.15, 0, 0, 0, false);
      jw.build(j, { thickness: 0.012 });
      grab.add(j);
    }
    slew.add(grab);
    root.add(base);
    return root;
  }

  rigMore() {
    this.kbase = this.part('kbase'); this.kslew = this.part('kslew'); this.kboom = this.part('kboom'); this.kjib = this.part('kjib'); this.kgrab = this.part('kgrab');
    this.jaws = [this.part('kjaw0'), this.part('kjaw1')];
    this.mainRam = new Ram(this.kslew, 0.055, 0.5, GRN);
    this.jibRam = new Ram(this.kboom, 0.045, 0.45, GRN);
    this.r1 = new THREE.Vector3(); this.r2 = new THREE.Vector3();
    this.cargo = []; this.cargoW = 0; this.held = null;
  }
  // the crane's pose: slew (radians, 0 = forward over the cab), r, y (the grapple's hanging pin from the boom's foot:
  // out and up), yaw (the grapple's turn, truck frame), open (0 shut .. 1 wide)
  applyCrane() {
    const p = this.pose;
    if (!p || !this.kslew) return;
    this.kslew.rotation.y = p.slew;
    const [a1, s] = solve2(p.r, p.y, LT.L1, LT.L2);
    this.kboom.rotation.x = -a1;
    this.kjib.rotation.x = -(s - a1);
    this.kgrab.position.set(0, LT.PIVY + LT.L1 * Math.sin(a1) + LT.L2 * Math.sin(s), LT.L1 * Math.cos(a1) + LT.L2 * Math.cos(s));
    this.kgrab.rotation.y = wrapAngle(p.yaw - p.slew);
    this.jaws[0].rotation.x = -0.55 * p.open;
    this.jaws[1].rotation.x = 0.55 * p.open;
    // the rams follow their lugs: column to main boom, main boom to the outer boom's knuckle
    const A = this.r1, B = this.r2;
    A.set(0, LT.PIVY - 0.42, 0.14);
    B.set(0, -0.12, 0.62).applyAxisAngle(AX_X, -a1); B.y += LT.PIVY;
    this.mainRam.set(A, B);
    A.set(0, 0.14, 0.35);
    B.set(0, 0.12, -0.16).applyAxisAngle(AX_X, -(s - a1)); B.z += LT.L1;
    this.jibRam.set(A, B);
  }
  animateMore() { this.applyCrane(); }
  update(dt, time) {
    const r = super.update(dt, time);
    if (r && (this.held || this.cargo.length)) this.placeCargo();
    return r;
  }

  // ---------- reach ----------
  // the crane pose that puts the grapple's jaws round a world point (x, y = the middle of the thing, z)
  // (in the crane base's own frame, so a truck standing on a slope still reaches the right spot)
  polarOf(x, y, z) {
    this.kbase.updateWorldMatrix(true, false);
    const q = this.kbase.worldToLocal(_lp.set(x, y, z));
    return { slew: Math.atan2(q.x, q.z), r: Math.hypot(q.x, q.z), y: q.y + LT.HANG - LT.PIVY };
  }
  reaches(x, y, z) {
    const p = this.polarOf(x, y, z);
    return p.r > 1.0 && Math.hypot(p.r, p.y) < LT.L1 + LT.L2 - 0.08;
  }
  // how high a thing's middle sits over its base
  midOf(t) { return Math.max(0.05, t.spec.h * 0.5); }
  // which way the grapple turns to hold a thing lying at world yaw a (the nearer of the two ways round)
  yawFor(a) {
    const cur = this.pose.yaw, y = wrapAngle(a - this.heading);
    return Math.abs(wrapAngle(y - cur)) <= Math.PI / 2 ? y : wrapAngle(y + Math.PI);
  }
  freeSlot() { const used = new Set(this.cargo.map((c) => c.slot)); for (let k = 0; k < LT_SLOTS.length; k++) if (!used.has(k)) return k; return -1; }
  slotPoint(k, out = _lp) {
    const [sx, sy] = LT_SLOTS[k];
    this.root.updateMatrix();
    return out.set(sx, LT.BUNK_Y + sy, LT.BUNK_Z).applyMatrix4(this.root.matrix);
  }
  // wood lying out within r of (x, z), nearest first
  woodNear(x, z, r) {
    const P = propsOf(this);
    if (!P) return [];
    return P.toys.filter((t) => t.st === 'out' && LT_WOOD.includes(t.k) && Math.hypot(t.x - x, t.z - z) < r + t.spec.r * 0.5)
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  // ---------- standing beside a spot ----------
  // a place to park so (x, z) is out to one side of the crane, about LT.SIDE away (the side with more room)
  standBy(x, z) {
    const p = this.root.position;
    let ux = x - p.x, uz = z - p.z, d = Math.hypot(ux, uz);
    if (d < 3) { [ux, uz] = this.fwd(); } else { ux /= d; uz /= d; }
    let best = null, bc = Infinity;
    for (const sd of [1, -1]) {
      const nx = uz * sd, nz = -ux * sd;
      const sx = x - ux * LT.COLZ - nx * LT.SIDE, sz = z - uz * LT.COLZ - nz * LT.SIDE;
      const [cx, cz] = this.clampXZ(sx, sz, 1.0);
      const cost = this.crowd(cx, cz) * 10 + Math.hypot(cx - sx, cz - sz) * 4 + Math.hypot(cx - p.x, cz - p.z) * 0.05;
      if (cost < bc) { bc = cost; best = [cx, cz, Math.atan2(ux, uz)]; }
    }
    return best;
  }
  // drive beside the spot unless the crane already reaches it from here, then `then` (a step list maker)
  goBeside(x, z, y, then, tries = 0) {
    return { k: 'call', fn() {
      if (this.reaches(x, y(), z) || tries >= 2) { this.steps.unshift(...then.call(this)); return; }
      const [sx, sz, face] = this.standBy(x, z);
      const leg = { k: 'drive', x: sx, z: sz, tol: 0.45 };
      if (tries) leg.face = face;   // second go: come in lined up
      this.steps.unshift(poseStep(0.6, () => this.rest()), leg, this.goBeside(x, z, y, then, tries + 1));
    } };
  }

  // ---------- picking up and laying down ----------
  take(t) {
    const P = propsOf(this);
    if (!P || t.st !== 'out') return false;
    // the jaws have to be round it (it may have been nudged away, or be out of reach)
    this.kgrab.updateWorldMatrix(true, false);
    const G = this.kgrab.localToWorld(_lp.set(0, -LT.HANG, 0));
    if (Math.hypot(G.x - t.x, G.z - t.z) > 0.5 + t.spec.r * 0.3 || Math.abs(G.y - (t.y + this.midOf(t))) > 0.45) return false;
    if (P.hold) P.hold(t); else t.st = 'held';
    this.held = { t, mid: this.midOf(t) };
    this.shake = Math.max(this.shake, t.spec.heavy ? 0.3 : 0.12);
    this.weigh();
    return true;
  }
  pickSteps(t) {
    const mid = this.midOf(t);
    const at = (up) => () => ({ ...this.polarOf(t.x, t.y + mid + up, t.z), yaw: this.yawFor(t.yaw) });
    return [
      poseStep(1.5, () => ({ ...at(0.55)(), open: 1 })),
      poseStep(0.8, at(0)),
      poseStep(0.5, () => ({ open: 0 })),
      { k: 'call', fn() {
        if (!this.take(t)) { this.steps.unshift(poseStep(0.5, () => ({ y: this.pose.y + 0.5, open: 0.3 }))); return; }
        const slot = this.freeSlot();
        if (slot < 0) { this.steps.unshift(...this.laySteps(this.root.position.x, this.root.position.z, true)); return; }
        const S = () => this.slotPoint(slot);
        this.steps.unshift(
          poseStep(0.8, () => ({ y: this.pose.y + 0.8 })),
          poseStep(1.6, () => { const q = S(); return { ...this.polarOf(q.x, q.y + this.held.mid + 0.5, q.z), yaw: Math.PI / 2 }; }),
          poseStep(0.7, () => { const q = S(); return this.polarOf(q.x, q.y + this.held.mid, q.z); }),
          poseStep(0.4, () => ({ open: 1 })),
          { k: 'call', fn() { this.stow(slot); } },
        );
      } },
    ];
  }
  // what the grapple holds goes onto the bunk: it rides from now on
  stow(slot) {
    const h = this.held;
    this.held = null;
    if (!h || h.t.st !== 'held') return;
    const t = h.t;
    t.st = 'ride'; t.on = this; t.vy = 0; t.hop = 0; t.float = false;
    this.cargo.push({ t, slot });
    const q = this.slotPoint(slot);
    if (this.particles) this.particles.dust({ x: q.x, y: q.y + 0.05, z: q.z }, t.spec.heavy ? 2 : 1);
    if (this.audio && this.audio.bonk) this.audio.bonk(t.spec.heavy ? 0.5 : 0.25, t.spec.heavy ? 0.8 : 1.2);
    this.shake = Math.max(this.shake, t.spec.heavy ? 0.3 : 0.1);
    this.weigh();
  }
  // lay everything on the bunk down round (x, z), top layer first, in a little fan pointing away from the truck
  laySteps(x, z, holding = false) {
    const out = [];
    const n = this.cargo.length + (holding && this.held ? 1 : 0);
    let k = 0;
    const spot = (i) => {
      const C = this.local(0, LT.COLZ, new THREE.Vector3());
      let rx = x - C.x, rz = z - C.z;
      const d = Math.hypot(rx, rz) || 1; rx /= d; rz /= d;
      const tx = -rz, tz = rx, off = (i - (n - 1) / 2) * 0.46, back = (i % 2) * 0.28 - 0.14;
      return { x: x + tx * off + rx * back, z: z + tz * off + rz * back, yaw: Math.atan2(-rz, rx) };
    };
    const lay = (i) => [
      poseStep(1.6, () => { const s = spot(i); return { ...this.polarOf(s.x, this.ground(s.x, s.z) + this.held.mid + 0.55, s.z), yaw: this.yawFor(s.yaw) }; }),
      poseStep(0.7, () => { const s = spot(i); return this.polarOf(s.x, this.ground(s.x, s.z) + this.held.mid + 0.04, s.z); }),
      poseStep(0.4, () => ({ open: 1 })),
      { k: 'call', fn() { this.letGo(); } },
    ];
    if (holding && this.held) out.push(...lay(k++));
    const order = this.cargo.slice().sort((a, b) => b.slot - a.slot);
    for (const c of order) {
      const i = k++;
      out.push({ k: 'call', fn() {
        if (!this.cargo.includes(c) || c.t.st !== 'ride' || c.t.on !== this) return;
        const q = () => this.slotPoint(c.slot);
        this.steps.unshift(
          poseStep(1.4, () => { const p = q(); return { ...this.polarOf(p.x, p.y + this.midOf(c.t) + 0.5, p.z), yaw: Math.PI / 2, open: 1 }; }),
          poseStep(0.6, () => { const p = q(); return this.polarOf(p.x, p.y + this.midOf(c.t), p.z); }),
          poseStep(0.45, () => ({ open: 0 })),
          { k: 'call', fn() {
            const j = this.cargo.indexOf(c);
            if (j < 0) return;
            this.cargo.splice(j, 1);
            const P = propsOf(this);
            if (P && P.hold) P.hold(c.t); else c.t.st = 'held';
            c.t.on = null;
            this.held = { t: c.t, mid: this.midOf(c.t) };
            this.weigh();
            this.steps.unshift(poseStep(0.7, () => ({ y: this.pose.y + 0.7 })), ...lay(i));
          } },
        );
      } });
    }
    out.push(poseStep(1.2, () => this.rest()));
    return out;
  }
  // the grapple opens over the ground: what it held drops the last few centimetres onto the sand
  letGo() {
    const h = this.held;
    this.held = null;
    if (!h) return;
    const t = h.t;
    if (t.st !== 'held') return;
    const P = propsOf(this);
    if (P && P.release) P.release(t); else { t.st = 'out'; t.vy = 0; }
    this.weigh();
  }
  weigh() {
    let w = 0;
    for (const c of this.cargo) w += c.t.spec.heavy ? 0.3 : 0.1;
    if (this.held) w += this.held.t.spec.heavy ? 0.15 : 0.05;
    this.cargoW = Math.min(1, w);
  }
  placeCargo() {
    this.root.updateMatrix();
    const C = this.cargo;
    _fq.copy(this.root.quaternion).multiply(_fq2.setFromAxisAngle(AX_Y, Math.PI / 2));
    for (let i = C.length - 1; i >= 0; i--) {
      const t = C[i].t;
      if (t.st !== 'ride' || t.on !== this) { C.splice(i, 1); this.weigh(); continue; }   // the sand was raked
      const P = this.slotPoint(C[i].slot);
      t.x = P.x; t.y = P.y; t.z = P.z; t.yaw = this.heading + Math.PI / 2;
      t.obj.position.copy(P);
      t.obj.quaternion.copy(_fq);
    }
    const h = this.held;
    if (h) {
      const t = h.t;
      if (t.st !== 'held') { this.held = null; this.weigh(); return; }
      this.kgrab.updateWorldMatrix(true, false);
      const P = this.kgrab.localToWorld(_lp.set(0, -LT.HANG, 0));
      t.x = P.x; t.z = P.z; t.y = P.y - h.mid; t.yaw = this.heading + this.pose.yaw;
      t.obj.position.set(t.x, t.y, t.z);
      t.obj.quaternion.setFromAxisAngle(AX_Y, t.yaw);
    }
  }

  // ---------- orders ----------
  // planned when the order starts running (the job ring's Dump marks the order just after it is queued)
  plan(o) { return [{ k: 'call', fn() { this.steps.unshift(...this.planNow(o)); } }]; }
  planNow(o) {
    const steps = [];
    const room = LT_SLOTS.length - this.cargo.length;
    const wood = o.drop ? [] : this.woodNear(o.x, o.z, LT.NEAR).slice(0, Math.max(0, room));
    if (wood.length) {
      for (const t of wood) {
        steps.push({ k: 'call', fn() {
          if (t.st !== 'out' || this.freeSlot() < 0) return;
          this.steps.unshift(this.goBeside(t.x, t.z, () => t.y + this.midOf(t), () => (t.st === 'out' ? this.pickSteps(t) : [])));
        } });
      }
      steps.push(poseStep(1.2, () => this.rest()));
      return steps;
    }
    if (this.cargo.length) {
      steps.push(this.goBeside(o.x, o.z, () => this.ground(o.x, o.z) + 0.2, () => this.laySteps(o.x, o.z)));
      return steps;
    }
    if (o.area) return [];
    return [{ k: 'drive', x: o.x, z: o.z, tol: 0.6 }];
  }
  // a painted patch: every bit of wood lying in it is fetched; with nothing to fetch and a load on, it goes there
  planArea(reg) {
    const P = propsOf(this), I = reg.info();
    const out = [];
    if (P) for (const t of P.toys) if (t.st === 'out' && LT_WOOD.includes(t.k) && inArea(reg, t.x, t.z, 0.3) && out.length < 5) out.push({ x: t.x, z: t.z });
    if (!out.length) out.push({ x: I.cx, z: I.cz });
    return out;
  }
  onStop() {
    if (this.held) {
      const h = this.held;
      this.steps.push(poseStep(0.6, () => ({ y: this.pose.y - 0.2 })), poseStep(0.3, () => ({ open: 1 })), { k: 'call', fn() { if (this.held === h) this.letGo(); } });
    }
    this.steps.push(poseStep(1.0, () => this.rest()));
  }
  dropLoad() { if (this.held) this.letGo(); }
  cancelOrders() { super.cancelOrders(); }
}

// ------------------------------------------------------------------ rock breaker
// A small tracked digger with a hydraulic hammer where the bucket would be. A tap on a rock or boulder: it drives up,
// swings its arm over and hammers (tap, tap, tap with little puffs of dust) until the rock cracks into a few smaller
// rocks; it goes on with the pieces in its reach, rocks to pebbles, pebbles to a patch of gravel ground. A tap on the
// sand: it hammers that spot a while, loosening it, then tamps it firm. Nothing flies far and nothing is loud.
const RK = { TX: 0.6, A: 0.72, R: 0.2, UY: 0.52, P0: [-0.16, 0.42, 0.5], L1: 1.45, L2: 1.0, HL: 1.06, TAP: 0.34, MAX: 12 };
const RK_REACH = RK.P0[2] + 1.7;
const RK_WORK = 1.0;          // the brush paints orange this near a rock (or on bare rock ground), grey elsewhere
// what each rock breaks into (a pebble breaks into gravel ground)
const BREAKS = { boulder: ['rock', 'rock2', 'pebble'], boulder2: ['rock', 'rock', 'pebble'], rock2: ['rock', 'pebble'], rock: ['pebble', 'pebble'], pebble: [] };
const RBRK = {
  kind: 'rockbreaker', label: 'Rock Breaker', action: 'break', steer: 'track', speed: 1.25, turnRate: 1.35,
  radius: 1.75, halfSize: { x: 0.95, y: 2.3, z: 1.65 }, boxOffset: { x: 0, y: 0, z: 0.5 },
  discs: [[0.42, 0.92], [-0.42, 0.92]], foot: { l: 0.85, w: 0.6 },
  voice: { pitch: 1.12, gain: 0.45, kind: 'tracks' },
  prints: { pitch: 0.2, at: [[0.6, 0.7], [0.6, 0], [0.6, -0.7], [-0.6, 0.7], [-0.6, 0], [-0.6, -0.7]], w: 0.34, l: 0.06, a: 0.22 },
  press: [[0.6, 0, 0.85, 0.17, 0.06], [-0.6, 0, 0.85, 0.17, 0.06]],
  dust: [[0.6, -1.0], [-0.6, -1.0]],
  hits: [[0, 0.7, 0], [0.3, 1.3, 0.2], [0, 0.9, -0.8], [-0.16, 1.2, 1.4]],
};
export class RockBreaker extends Machine {
  static SPEC = RBRK;
  constructor(o) {
    super(o, RBRK);
    this.pose = this.rest();
    this.bob = 0; this.kick = 0; this.breaks = 0;
    this.applyArm();
  }
  rest() { return { swing: 0, r: 1.25, y: 0.38 }; }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    const { TX, A, R } = RK;
    // the undercarriage: two track frames with rollers and front idlers, a centre body and the turntable ring
    for (const sx of [-1, 1]) {
      const x = sx * TX;
      b.add(rbox(0.22, 0.22, A * 2 + 0.05, 0.05), Y, x, R, 0);
      for (const z of [-0.45, -0.15, 0.15, 0.45]) b.add(pin(0.075, 0.28), DK, x, 0.13, z);
      b.add(pin(0.055, 0.26), DK, x, 2 * R - 0.08, 0);
      b.add(box(0.04, 0.1, A * 1.5), DK, x + sx * 0.13, 0.18, 0);
      b.add(pin(0.19, 0.2), DK, x, R, A);
      b.add(pin(0.13, 0.24), BK, x, R, A);
      b.add(pin(0.05, 0.27), ST, x, R, A);
      D.boltRing(b, x + sx * 0.12, R, A, sx > 0 ? 'x' : '-x', 0.1, 5, 0.8);
    }
    b.add(rbox(0.9, 0.24, 1.1, 0.05), DK, 0, 0.36, 0);
    b.add(cyl(0.46, 0.08, 22), BK, 0, 0.49, 0);
    // a little dozer blade on the front of the undercarriage
    for (const sx of [-1, 1]) b.add(box(0.08, 0.08, 0.45), Y, sx * 0.35, 0.3, 0.72, 0.25, 0, 0);
    b.add(profile([[1.02, 0.04], [1.1, 0.04], [1.1, 0.3], [1.06, 0.36], [0.98, 0.32]], 1.5, 0.012), Y);
    b.add(box(1.5, 0.04, 0.05), ST, 0, 0.03, 1.1, 0, 0, 0, false);
    D.chevrons(b, 1.1, 0.1, 0, 0.2, 1.105, 'z');
    b.build(root);
    // sprockets at the back turn with the tracks
    for (let k = 0; k < 2; k++) {
      const sx = k ? 1 : -1;
      const spr = new THREE.Group(); spr.name = 'rspr' + k;
      spr.position.set(sx * TX, R, -A);
      const sp = new CB();
      sp.add(pin(0.18, 0.2), DK);
      sp.add(pin(0.09, 0.24), ST);
      for (let j = 0; j < 8; j++) { const a = j / 8 * TAU; sp.add(box(0.18, 0.055, 0.055), DK, 0, Math.cos(a) * 0.19, Math.sin(a) * 0.19, -a); }
      D.boltRing(sp, sx * 0.11, 0, 0, sx > 0 ? 'x' : '-x', 0.06, 5, 0.7);
      sp.build(spr, { thickness: 0.012 });
      root.add(spr);
    }

    // the upper: deck, counterweight, engine hood, cab with its operator, kingpost; it swings on the turntable
    const up = new THREE.Group(); up.name = 'upper';
    up.position.set(0, RK.UY, 0);
    const u = new CB();
    u.add(rbox(1.36, 0.16, 1.7, 0.05), Y, 0, 0.08, -0.12);
    u.add(rbox(1.36, 0.46, 0.42, 0.12), Y, 0, 0.36, -0.82);                        // counterweight
    u.add(box(1.2, 0.06, 0.3), YD, 0, 0.6, -0.82);
    u.addT(box(1.1, 0.1, 0.02), m.hazard, 0, 0.32, -1.035);
    for (const sx of [-1, 1]) u.add(box(0.1, 0.07, 0.03), LR, sx * 0.5, 0.48, -1.035, 0, 0, 0, false);
    u.add(rbox(0.6, 0.4, 0.95, 0.06), Y, -0.33, 0.36, -0.22);                     // engine hood
    u.add(box(0.5, 0.03, 0.85), YD, -0.33, 0.565, -0.22);
    u.addT(box(0.02, 0.22, 0.55), m.grille, -0.635, 0.36, -0.25);
    const ex = stack(u, -0.48, 0.56, -0.5, 0.3, 0.045);
    precleaner(u, -0.2, 0.56, -0.45);
    const roofY = cab(u, { x: 0.3, y: 0.16, z: 0.2, w: 0.72, h: 0.92, d: 0.88, mirror: 1, lever: true });
    u.add(rbox(0.3, 0.34, 0.34, 0.05), Y, RK.P0[0], RK.P0[1] - 0.12, RK.P0[2] - 0.06);   // kingpost
    u.add(pin(0.06, 0.36), ST, RK.P0[0], RK.P0[1], RK.P0[2]);
    u.add(box(0.14, 0.12, 0.14), DK, RK.P0[0], 0.2, RK.P0[2] + 0.18);              // boom ram lug
    const l0 = lamp(u, RK.P0[0] - 0.2, 0.55, RK.P0[2] + 0.06, 1, 0.8);
    rails(u, [[-0.62, 0.62, -0.62], [-0.64, 0.78, -0.5], [-0.64, 0.78, 0.1], [-0.62, 0.62, 0.2]], 0.016, DK);
    D.number(u, 3, 0.681, 0.42, -0.85, 'x', 0.55);
    D.number(u, 3, -0.681, 0.42, -0.85, '-x', 0.55);
    D.brand(u, 0.3, 0.12, 0.665, 'z', 0.4);
    D.louvres(u, -0.636, 0.38, -0.65, 0.3, 0.2, '-x', 4);
    const l1 = lamp(u, 0.3, roofY - 0.02, 0.66, 1, 0.7);
    u.build(up);
    marker(up, 'beaconAt', 0.48, roofY, 0.02);
    marker(up, 'exhaustAt', ...ex);
    lampMarker(up, 0, l0, 1, 0.8);
    lampMarker(up, 1, l1, 1, 0.7);
    // the boom, the stick and the hammer
    const boom = new THREE.Group(); boom.name = 'rboom';
    boom.position.set(...RK.P0);
    const bm = new CB();
    const L1 = RK.L1, L2 = RK.L2;
    bm.add(profile([[-0.14, -0.1], [0.3, -0.08], [0.82, 0.1], [L1 - 0.1, -0.07], [L1 + 0.08, -0.04], [L1 + 0.08, 0.08], [L1 - 0.14, 0.12], [0.78, 0.34], [0.25, 0.18], [-0.14, 0.1]], 0.2), Y);
    bm.add(pin(0.05, 0.28), ST, 0, 0, L1);
    bm.add(box(0.1, 0.12, 0.12), DK, 0, 0.36, 0.72);                              // stick ram lug
    for (const hx of [-0.05, 0.05]) bm.add(tube([[hx, 0.12, 0.05], [hx, 0.3, 0.55], [hx, 0.32, 0.9], [hx, 0.14, L1 - 0.1]], 0.018), BK);
    D.stripe(bm, 0.101, 0.12, 0.55, 0.5, 'x', 'z');
    bm.build(boom);
    up.add(boom);
    const stick = new THREE.Group(); stick.name = 'rstick';
    stick.position.set(0, 0, L1);
    const sk = new CB();
    sk.add(profile([[-0.24, 0.05], [-0.14, 0.17], [0.4, 0.1], [L2 + 0.05, 0.05], [L2 + 0.05, -0.06], [0.4, -0.09], [-0.2, -0.07]], 0.15), Y);
    sk.add(pin(0.045, 0.24), ST, 0, 0, L2);
    sk.add(box(0.09, 0.1, 0.1), DK, 0, 0.15, -0.16);
    sk.add(box(0.08, 0.08, 0.1), DK, 0, 0.12, 0.45);
    for (const hx of [-0.05, 0.05]) sk.add(tube([[hx, 0.12, -0.1], [hx, 0.11, 0.5], [hx, 0.02, L2 - 0.1]], 0.016), BK);
    sk.build(stick);
    boom.add(stick);
    const ham = new THREE.Group(); ham.name = 'rhammer';
    ham.position.set(0, 0, L2);
    const hm = new CB();
    hm.add(rbox(0.26, 0.2, 0.3, 0.04), Y, 0, -0.06, 0.04);                       // mounting bracket
    hm.add(pin(0.045, 0.3), ST, 0, 0, 0);
    hm.add(box(0.1, 0.1, 0.1), DK, 0, 0.02, 0.17);
    hm.add(rbox(0.24, 0.6, 0.26, 0.06), DK, 0, -0.46, 0);                         // the hammer's body
    hm.add(box(0.25, 0.09, 0.27), RD, 0, -0.3, 0);                                // a red band
    hm.add(cyl(0.1, 0.12, 12), BK, 0, -0.8, 0);                                   // front head
    for (const sx of [-1, 1]) {
      D.boltLine(hm, [sx * 0.121, -0.22, 0.08], [sx * 0.121, -0.7, 0.08], 4, sx > 0 ? 'x' : '-x', 0.8);
      D.warn(hm, sx * 0.122, -0.55, -0.02, sx > 0 ? 'x' : '-x', 0.09);
    }
    D.hose(hm, [[0.06, -0.12, -0.12], [0.08, -0.06, -0.3], [0.06, 0.04, -0.45]], 0.016);
    hm.build(ham);
    const ch = new THREE.Group(); ch.name = 'rchisel';
    ch.position.set(0, -0.86, 0);
    const cc = new CB();
    cc.add(cyl(0.05, 0.18, 10), ST, 0, -0.09, 0);
    cc.add(cyl(0.012, 0.06, 10, 0.05), ST, 0, -0.21, 0);
    cc.build(ch, { thickness: 0.012 });
    ham.add(ch);
    stick.add(ham);
    root.add(up);
    return root;
  }

  rig() {
    this.upper = this.part('upper'); this.rboom = this.part('rboom'); this.rstick = this.part('rstick'); this.rham = this.part('rhammer'); this.chisel = this.part('rchisel');
    this.spr = [this.part('rspr0'), this.part('rspr1')];
    this.boomRam = new Ram(this.upper, 0.055, 0.5, Y);
    this.stickRam = new Ram(this.rboom, 0.045, 0.45, Y);
    this.hamRam = new Ram(this.rstick, 0.035, 0.32, Y);
    this.t1 = new THREE.Vector3(); this.t2 = new THREE.Vector3();
    let g = TEMPLATES.get('rbShoe');
    if (!g) {
      const shoe = new CB();
      shoe.add(box(0.34, 0.05, 0.14), BK);
      shoe.add(box(0.34, 0.035, 0.03), BK, 0, -0.04, 0.025);
      shoe.add(box(0.04, 0.04, 0.08), DK, 0.08, 0.04, 0);
      shoe.add(box(0.04, 0.04, 0.08), DK, -0.08, 0.04, 0);
      g = new THREE.Group();
      shoe.build(g, { thickness: 0.01, shadows: false });
      TEMPLATES.set('rbShoe', g);
    }
    const { A, R } = RK;
    this.perim = 4 * A + 2 * Math.PI * R;
    this.shoeN = Math.round(this.perim / 0.15);
    this.shoeMeshes = [];
    for (const c of g.children) {
      const im = new THREE.InstancedMesh(c.geometry, c.material, this.shoeN * 2);
      im.castShadow = !(c.material.side === THREE.BackSide);
      im.frustumCulled = false;
      this.model.add(im);
      this.shoeMeshes.push(im);
    }
    this.dummy = new THREE.Object3D();
    this.trackOffset = [0, 0];
    this.sag = [new Float32Array(SAG_N), new Float32Array(SAG_N)];
    this.layoutShoes();
  }
  feelTracks(k) { if (trackSag(this, this.sag, RK.TX, RK.A, k)) this.layoutShoes(); }
  layoutShoes() {
    const d = this.dummy, P = this.perim, { A, R, TX } = RK;
    for (let t = 0; t < 2; t++) {
      const x = t ? TX : -TX, off = this.trackOffset[t];
      for (let i = 0; i < this.shoeN; i++) {
        let s = ((i / this.shoeN) * P - off) % P;
        if (s < 0) s += P;
        let y, z, ang;
        if (s < 2 * A) { z = A - s; y = 0.025 + sagAt(this.sag[t], z, A); ang = 0; }
        else if (s < 2 * A + Math.PI * R) { const a = (s - 2 * A) / R; z = -A - Math.sin(a) * R; y = R - Math.cos(a) * R + 0.025 * Math.cos(a); ang = -a; }
        else if (s < 4 * A + Math.PI * R) { z = -A + (s - 2 * A - Math.PI * R); y = 2 * R - 0.025; ang = -Math.PI; }
        else { const a = (s - 4 * A - Math.PI * R) / R; z = A + Math.sin(a) * R; y = R + Math.cos(a) * R - 0.025 * Math.cos(a); ang = -Math.PI - a; }
        d.position.set(x, y, z); d.rotation.set(ang, 0, 0); d.updateMatrix();
        for (const im of this.shoeMeshes) im.setMatrixAt(t * this.shoeN + i, d.matrix);
      }
    }
    for (const im of this.shoeMeshes) im.instanceMatrix.needsUpdate = true;
    this.spr[0].rotation.x = this.trackOffset[0] / RK.R;
    this.spr[1].rotation.x = this.trackOffset[1] / RK.R;
  }
  trackMove(moved, dh) {
    this.trackOffset[0] += moved + dh * RK.TX;
    this.trackOffset[1] += moved - dh * RK.TX;
    this.layoutShoes();
  }

  // pose: swing (the upper's turn), r, y (the hammer's pin from the boom's foot pin: out and up, in the swing plane);
  // the hammer hangs straight down from its pin, bob lifts it for each blow and kick pushes the chisel out
  applyArm() {
    const p = this.pose;
    this.upper.rotation.y = p.swing;
    const [a1, s] = solve2(p.r, p.y + this.bob, RK.L1, RK.L2);
    this.rboom.rotation.x = -a1;
    this.rstick.rotation.x = -(s - a1);
    this.rham.rotation.x = s;
    this.chisel.position.y = -0.86 - this.kick * 0.06;
    const A = this.t1, B = this.t2;
    A.set(RK.P0[0], 0.2, RK.P0[2] + 0.18);
    B.set(0, -0.1, 0.62).applyAxisAngle(AX_X, -a1).add(_lp.set(...RK.P0));
    this.boomRam.set(A, B);
    A.set(0, 0.36, 0.72);
    B.set(0, 0.15, -0.16).applyAxisAngle(AX_X, -(s - a1)); B.z += RK.L1;
    this.stickRam.set(A, B);
    A.set(0, 0.12, 0.45);
    B.set(0, 0.02, 0.17).applyAxisAngle(AX_X, s); B.z += RK.L2;
    this.hamRam.set(A, B);
  }
  animate() { this.applyArm(); }

  // the pose that puts the chisel's tip on a world point (x, y, z), or null when the arm cannot reach it from here
  aimAt(x, y, z) {
    this.model.updateWorldMatrix(true, false);
    const q = this.model.worldToLocal(_lp.set(x, y, z)), lx = q.x, lz = q.z, rho = Math.hypot(lx, lz), px = RK.P0[0];
    if (rho < Math.abs(px) + 0.6) return null;
    const swing = Math.atan2(lx, lz) - Math.asin(px / rho);
    const r = Math.sqrt(rho * rho - px * px) - RK.P0[2];
    const py = q.y + RK.HL - (RK.UY + RK.P0[1]);
    if (r < 0.75 || r > 2.25 || Math.abs(wrapAngle(swing)) > 1.7 || Math.hypot(r, py) > RK.L1 + RK.L2 - 0.06) return null;
    return { swing, r, y: py };
  }
  rockTop(t) { return t.y + t.spec.h * 0.88; }
  rockAt(x, z, r) {
    const P = propsOf(this);
    if (!P) return null;
    let best = null, bd = r;
    for (const t of P.toys) {
      if (t.st !== 'out' || !BREAKS[t.k]) continue;
      const d = Math.hypot(t.x - x, t.z - z) - t.spec.r * 0.4;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  // ---- what it works: rock only. A painted patch is taken only where there is rock in it (boulders and rocks lying
  // there, or bare rock ground, kind 6 or 7); the brush paints orange there and grey elsewhere (input.js, paint.js).
  // the kind of ground at (x, z): the sim window's own, else the preserve's map
  kindAt(x, z) {
    const s = this.sand;
    if (s.inside(x, z) && typeof s.materialAt === 'function') return s.materialAt(x, z);
    const st = s.far && s.far.store;
    return st && st.kindAt ? st.kindAt(x, z) : 0;
  }
  rockGround(x, z) { const k = this.kindAt(x, z); return k === 6 || k === 7; }
  // a standing boulder (the preserve's flora, not yet a prop) within r of (x, z)
  boulderNear(x, z, r) {
    const P = propsOf(this), F = P && P.fell ? P.fell.flora : null, k = F && F.kinds ? F.kinds.boulder : null;
    if (!k || !k.start) return false;
    const it = k.items;
    const cx0 = Math.max(0, Math.floor((x - r - 1 - MAP_X0) / CHUNK)), cx1 = Math.min(NCX - 1, Math.floor((x + r + 1 - MAP_X0) / CHUNK));
    const cz0 = Math.max(0, Math.floor((z - r - 1 - MAP_Z0) / CHUNK)), cz1 = Math.min(NCZ - 1, Math.floor((z + r + 1 - MAP_Z0) / CHUNK));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const ch = cz * NCX + cx;
      for (let i = k.start[ch]; i < k.start[ch + 1]; i++) {
        if (!it.alive[i]) continue;
        const rr = r + 0.45 * it.s[i], dx = it.x[i] - x, dz = it.z[i] - z;
        if (dx * dx + dz * dz < rr * rr) return true;
      }
    }
    return false;
  }
  // can the brush hand it this spot: a rock lying near (or a standing boulder), or bare rock ground under it
  canWorkAt(x, z) {
    const r = RK_WORK, P = propsOf(this);
    if (P) for (const t of P.toys) {
      if (t.st !== 'out' || !BREAKS[t.k] || Math.abs(t.x - x) > r + 1 || Math.abs(t.z - z) > r + 1) continue;
      if (Math.hypot(t.x - x, t.z - z) < r + t.spec.r * 0.4) return true;
    }
    return this.rockGround(x, z) || this.boulderNear(x, z, r);
  }
  // only a patch with rock in it is taken; anything else is no job (the paint fades, it stays where it is)
  workArea(shape) {
    const reg = Region.from(shape, this.sand.size);
    if (!reg || !reg.count) return false;
    if (!this.areaRock(reg).length) return false;
    return super.workArea(reg);
  }
  // the work in a patch: each rock lying in it (standing boulders there become props first, fell.js), then spots on
  // the bare rock ground in it (o.ground: broken up into gravel)
  areaRock(reg) {
    const out = [], P = propsOf(this), I = reg.info();
    const rad = Math.max(I.amax - I.amin, I.bmax - I.bmin) / 2 + 1;
    if (P && P.fell && P.fell.promoteNear && this.boulderNear(I.cx, I.cz, rad)) P.fell.promoteNear(I.cx, I.cz, rad);
    if (P) for (const t of P.toys) {
      if (out.length >= 8) break;
      if (t.st === 'out' && BREAKS[t.k] && inArea(reg, t.x, t.z, 0.4 + t.spec.r * 0.4)) out.push({ x: t.x, z: t.z });
    }
    let n = 0;
    for (const sp of reg.cover(1.5, 24)) {
      if (n >= 8) break;
      if (!this.rockGround(sp.x, sp.z) || out.some((q) => Math.hypot(q.x - sp.x, q.z - sp.z) < 1.2)) continue;
      out.push({ x: sp.x, z: sp.z, ground: true }); n++;
    }
    return out;
  }
  planArea(reg) {
    const list = this.areaRock(reg);
    reg.assign(list);
    return list;
  }
  // bare rock ground: a few blows on two spots side by side; each bites a little of the rock loose, and the broken
  // bits lie there as gravel (sim.js cutBelow gives the preserve's rock back as gravel; poured rock is laid as gravel)
  rockSteps(x, z) {
    const [rx, rz] = [Math.cos(this.heading), -Math.sin(this.heading)];
    const out = [];
    for (const [sx, sz] of [[x, z], [x + rx * 0.34, z + rz * 0.34]]) {
      const at = () => ({ x: sx, y: this.ground(sx, sz), z: sz });
      out.push(poseStep(0.7, () => this.aimAt(sx, this.ground(sx, sz) + 0.25, sz) || {}));
      out.push(poseStep(0.3, () => this.aimAt(sx, this.ground(sx, sz), sz) || {}));
      out.push(this.blows(5, at, (p) => this.chip(p.x, p.z)));
    }
    out.push(poseStep(0.4, () => ({ y: this.pose.y + 0.3 })), poseStep(0.8, () => this.rest()));
    return out;
  }
  // one blow on rock: a chip of it broken loose, lying as gravel round the chisel
  chip(x, z) {
    const sand = this.sand, mo = this.mo;
    if (!sand.inside(x, z, 0.3)) return;
    const g = sand.heightAt(x, z);
    const got = sand.cutBelow(x, z, 0.3, g - 0.05, 3, mo);
    if (got > 0) sand.addMound(x, z, 0.55, got, mo.v, 2);
    this.particles.spray({ x, y: g, z }, 4, 2);
    if (this.terrain) this.terrain.stamp(x, z, this.heading + Math.random(), 0.16, 0.16, 0.2);
  }

  plan(o) {
    const rock = o.drop ? null : this.rockAt(o.x, o.z, 1.0);
    const y = () => (rock ? this.rockTop(rock) : this.ground(o.x, o.z));
    const onRock = !rock && (o.ground || o.area) && this.rockGround(o.x, o.z);
    if (o.area && !rock && !onRock) return [];   // a painted rock already cracked (it broke up with the one before)
    const work = rock ? () => this.breakSteps(rock) : onRock ? () => this.rockSteps(o.x, o.z) : () => this.tampSteps(o.x, o.z);
    const steps = [];
    if (!this.aimAt(o.x, y(), o.z)) {
      const T = rock ? { x: rock.x, z: rock.z } : o;
      steps.push(poseStep(0.5, () => this.rest()));
      steps.push(...this.approachFront(T, RK_REACH));
    }
    steps.push({ k: 'call', fn() { this.breaks = 0; this.steps.unshift(...work()); } });
    return steps;
  }

  // a run of blows on whatever is under the chisel: each one a soft tap, a puff and a few chips (`hit` does the rest)
  blows(n, at, hit) {
    return { k: 'anim', dur: n * RK.TAP, fn(k, dt, s) {
      const ph = (s.t / RK.TAP) % 1, i = Math.floor(s.t / RK.TAP);
      // the hammer lifts slowly and drops quickly; the chisel jumps out as it lands
      this.bob = 0.07 * (ph < 0.72 ? ease(ph / 0.72) : 1 - (ph - 0.72) / 0.28);
      this.kick = ph < 0.15 ? 1 - ph / 0.15 : 0;
      if (i !== (s.i ?? -1) && i < n) {
        s.i = i;
        const p = at.call(this);
        if (this.audio && this.audio.hammerTap) this.audio.hammerTap(0.8 + Math.random() * 0.3);
        this.particles.tapPuff({ x: p.x, y: p.y, z: p.z });
        this.shake = Math.max(this.shake, 0.18);
        hit.call(this, p, i);
      }
      if (k >= 1) { this.bob = 0; this.kick = 0; }
      this.work = 0.8;
      return 0.7;
    } };
  }
  breakSteps(t) {
    const top = () => ({ x: t.x, y: this.rockTop(t), z: t.z });
    const gone = () => t.st !== 'out';
    return [
      poseStep(0.9, () => { const a = this.aimAt(t.x, this.rockTop(t) + 0.3, t.z); return a || {}; }),
      { k: 'call', fn() { if (gone() || !this.aimAt(t.x, this.rockTop(t), t.z)) { this.steps.length = 0; this.steps.push(poseStep(0.8, () => this.rest())); } } },
      poseStep(0.35, () => this.aimAt(t.x, this.rockTop(t), t.z) || {}),
      this.blows(t.spec.heavy ? 6 : 4, top, (p) => this.particles.spray({ x: p.x, y: p.y, z: p.z }, 3, 2)),
      { k: 'call', fn() { this.crack(t); } },
    ];
  }
  // the rock cracks: smaller pieces roll out (a pebble becomes gravel ground), then on to the next rock in reach
  crack(t) {
    const P = propsOf(this);
    if (!P || t.st !== 'out') { this.steps.unshift(poseStep(0.8, () => this.rest())); return; }
    const x = t.x, z = t.z, g = this.ground(x, z), kinds = BREAKS[t.k] || [];
    if (P.crack) P.crack(t, kinds); else { t.st = 'gone'; if (t.obj && t.obj.parent) t.obj.parent.remove(t.obj); }
    this.gravel(x, z, kinds.length ? 0.6 : 1.6, kinds.length ? 0.5 : 0.6);
    this.particles.dust({ x, y: g + 0.1, z }, kinds.length ? 3 : 2);
    this.particles.spray({ x, y: g + 0.15, z }, kinds.length ? 10 : 7, 2);
    if (this.audio && this.audio.bonk) this.audio.bonk(0.5, 0.7);
    this.shake = Math.max(this.shake, 0.3);
    this.breaks++;
    const next = this.breaks < RK.MAX ? this.nextRock(x, z) : null;
    this.steps.unshift(...(next ? this.breakSteps(next) : [poseStep(0.4, () => ({ y: this.pose.y + 0.3 })), poseStep(0.9, () => this.rest())]));
  }
  // broken rock lies as gravel: the skin of the ground round (x, z) and the rock's own bits become gravel
  gravel(x, z, vol, R) {
    const sand = this.sand, mo = this.mo;
    if (!sand.inside(x, z, 0.3)) return;
    const got = sand.cutBelow(x, z, R, sand.heightAt(x, z) - 0.025, 40, mo);
    sand.addMound(x, z, R + 0.08, got + vol, (mo.v || 0) * 0.5, 2);
  }
  // the biggest rock left within reach near (x, z)
  nextRock(x, z) {
    const P = propsOf(this);
    if (!P) return null;
    let best = null, bs = -Infinity;
    for (const t of P.toys) {
      if (t.st !== 'out' || !BREAKS[t.k]) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d > 1.8 || !this.aimAt(t.x, this.rockTop(t), t.z)) continue;
      const sc = t.spec.r * 3 - d;
      if (sc > bs) { bs = sc; best = t; }
    }
    return best;
  }
  // the sand: two spots side by side, a few blows each (the ground loosens), then tamped firm
  tampSteps(x, z) {
    const [rx, rz] = [Math.cos(this.heading), -Math.sin(this.heading)];
    const spots = [[x, z], [x + rx * 0.32, z + rz * 0.32]];
    const out = [];
    for (const [sx, sz] of spots) {
      const at = () => ({ x: sx, y: this.ground(sx, sz), z: sz });
      out.push(poseStep(0.7, () => this.aimAt(sx, this.ground(sx, sz) + 0.25, sz) || {}));
      out.push(poseStep(0.3, () => this.aimAt(sx, this.ground(sx, sz), sz) || {}));
      out.push(this.blows(5, at, (p) => this.loosen(p.x, p.z)));
    }
    out.push({ k: 'call', fn() {
      for (const [sx, sz] of spots) if (this.sand.inside(sx, sz, 0.3)) this.sand.packAt(sx, sz, 0.42, 0.7, 0.6);
      const [fx, fz] = this.fwd();
      if (this.sand.inside(x, z, 0.5)) this.sand.flattenRect(x, z, fx, fz, 0.35, 0.45, 0.2);
    } });
    out.push(poseStep(0.4, () => ({ y: this.pose.y + 0.3 })), poseStep(0.8, () => this.rest()));
    return out;
  }
  // one blow on the sand: a thin skin of it is broken loose and lies loose round the chisel
  loosen(x, z) {
    const sand = this.sand, mo = this.mo;
    if (!sand.inside(x, z, 0.3)) return;
    const g = sand.heightAt(x, z);
    const got = sand.cutBelow(x, z, 0.26, g - 0.012, 2.5, mo);
    if (got > 0) sand.addMound(x, z, 0.5, got, mo.v, mo.mat);
    this.particles.spray({ x, y: g, z }, 3, got > 0 ? mo.mat : undefined);
    if (this.terrain) this.terrain.stamp(x, z, this.heading + Math.random(), 0.16, 0.16, 0.2);
  }
  onStop() { this.bob = 0; this.kick = 0; this.steps.push(poseStep(0.9, () => this.rest())); }
  onSleep() { this.bob = 0; this.kick = 0; }
}

// ------------------------------------------------------------------ snowplow
// An orange truck with a big angled plow blade in front and a salt spreader behind. It plows like a gentle grader: the
// blade skims the loose top of the ground (and anything sticking up) and rolls it off the trailing end into a ridge
// beside its path, then turns the blade the other way for the next pass. The push only moves whatever loose ground is
// there (sand, soil, gravel, clay, or snow once the preserve has it), keeping its kind. The spinner behind throws a
// little salt while it plows.
const SP = { PZ: 2.8, HW: 1.38, A: 0.42, SKIM: 0.04, CAP: 50 };
const PLOWT = {
  ...TRUCK_COMMON, kind: 'snowplow', label: 'Snowplow', action: 'plow', speed: 1.9, capacity: 0, helps: false,
  radius: 3.05, halfSize: { x: 1.42, y: 2.2, z: 2.76 }, boxOffset: { x: 0, y: 0, z: 0.44 },
  discs: [[2.62, 1.25], [1.25, 1.0], [-0.95, 1.12]],
  voice: { pitch: 0.86, gain: 0.48, kind: 'big' },
  hits: [[0, 1.3, 1.5], [0, 1.2, 0.0], [0, 1.2, -1.3], [0, 0.55, 2.95]],
  bed: [0, 1.4, -1.1],
};
const SALT = [0.96, 0.96, 0.94];
export class Snowplow extends TruckBase {
  static SPEC = PLOWT;
  constructor(o) { super(o, PLOWT); this.bladeT = 1; this.plowA = SP.A; this.side = 1; this.plowing = 0; this.applyPlow(); }

  static buildTemplate() {
    const root = new THREE.Group();
    const m = mats();
    const b = new CB();
    const c = truckChassis(b, OR);
    FD.truck(b, 6);
    // plow mount on the front of the frame, and the lift ram's base
    for (const sx of [-1, 1]) b.add(box(0.12, 0.26, 0.3), DK, sx * 0.42, 0.55, 2.2);
    b.add(box(0.22, 0.12, 0.16), DK, 0, 0.62, 2.3);
    // the salt spreader: a V hopper of salt on the back of the frame, a grid on top, a chute down to the spinner
    const hop = profile([[-0.24, 0], [0.24, 0], [0.84, 0.72], [-0.84, 0.72]], 1.6, 0.02).rotateY(Math.PI / 2);
    b.add(hop, ST, 0, 0.78, -1.2);
    for (const sx of [-1, 1]) b.add(box(0.07, 0.07, 1.66), DK, sx * 0.84, 1.53, -1.2);   // the hopper's rim
    for (const sz of [-1, 1]) b.add(box(1.75, 0.07, 0.07), DK, 0, 1.53, -1.2 + sz * 0.8);
    b.add(box(1.6, 0.04, 1.5), WH, 0, 1.47, -1.2, 0, 0, 0, false);                 // the salt, heaped a little
    b.add(sphere(0.5, 14, 8).scale(1.4, 0.16, 1.3), WH, 0, 1.48, -1.2, 0, 0, 0, false);
    for (const k of [-1, 1]) b.add(box(0.025, 0.025, 1.6), GR, k * 0.42, 1.57, -1.2, 0, 0, 0, false);
    for (const sx of [-1, 1]) {
      b.add(box(0.06, 0.42, 0.06), DK, sx * 0.3, 0.9, -0.48);
      b.add(box(0.06, 0.42, 0.06), DK, sx * 0.3, 0.9, -1.92);
      D.stripe(b, sx * 0.86, 1.3, -1.2, 1.3, sx > 0 ? 'x' : '-x', 'z');
    }
    b.add(box(0.3, 0.16, 0.42), DK, 0, 0.72, -2.1);                                 // conveyor end
    b.add(box(0.2, 0.3, 0.18), ST, 0, 0.6, -2.3);                                   // chute
    D.warn(b, 0, 1.15, -2.0, '-z', 0.14);
    b.build(root);
    marker(root, 'beaconAt', -0.55, c.roofY, 1.25);
    marker(root, 'exhaustAt', ...c.ex);
    lampMarker(root, 0, c.l0); lampMarker(root, 1, c.l1);
    truckWheels(root);
    // the spinner disc that throws the salt
    const spin = new THREE.Group(); spin.name = 'spinner';
    spin.position.set(0, 0.42, -2.42);
    const sp = new CB();
    sp.add(cyl(0.24, 0.03, 18), DK);
    for (let k = 0; k < 4; k++) sp.add(box(0.4, 0.07, 0.025), Y, 0, 0.04, 0, 0, k * Math.PI / 4, 0);
    sp.add(cyl(0.04, 0.1, 8), ST, 0, 0.06, 0);
    sp.build(spin, { thickness: 0.012 });
    root.add(spin);
    // the plow: a push frame that lifts, with the curved blade turning on it
    const plow = new THREE.Group(); plow.name = 'plow';
    const pf = new CB();
    for (const sx of [-1, 1]) pf.add(tube([[sx * 0.42, 0.5, 2.2], [sx * 0.3, 0.44, 2.42], [sx * 0.1, 0.4, SP.PZ - 0.12]], 0.045), DK);
    pf.add(rbox(0.5, 0.12, 0.2, 0.03), DK, 0, 0.4, SP.PZ - 0.12);
    pf.add(box(0.12, 0.55, 0.12), DK, 0, 0.72, 2.42);                              // lift mast
    pf.add(pin(0.04, 0.2), ST, 0, 0.98, 2.42);
    for (const sx of [-1, 1]) pf.add(box(0.1, 0.1, 0.1), DK, sx * 0.34, 0.42, 2.42, 0, 0, 0, false);
    pf.build(plow);
    const mold = new THREE.Group(); mold.name = 'mold';
    mold.position.set(0, 0, SP.PZ);
    const ml = new CB();
    const fr = [], bk = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, y = 0.03 + t * 0.78, cv = Math.sin(t * Math.PI) * 0.13;
      fr.push([0.18 - cv + t * t * 0.14, y]);
      bk.push([0.08 - cv + t * t * 0.11, y]);
    }
    ml.add(profile([...fr, ...bk.reverse()], SP.HW * 2, 0.012), Y);
    ml.add(box(SP.HW * 2, 0.06, 0.06), ST, 0, 0.04, 0.19);                         // cutting edge
    for (let k = 0; k < 6; k++) ml.add(box(0.05, 0.5, 0.1), YD, -SP.HW + 0.25 + k * (SP.HW * 2 - 0.5) / 5, 0.38, -0.0);
    ml.add(box(SP.HW * 1.8, 0.07, 0.08), YD, 0, 0.22, 0.0);
    ml.add(box(SP.HW * 2.02, 0.05, 0.12), DK, 0, 0.83, 0.28);                      // top rubber flap rail
    for (const sx of [-1, 1]) {
      ml.add(profile([[0.0, 0.03], [0.22, 0.03], [0.34, 0.82], [0.06, 0.82]], 0.04), YD, sx * (SP.HW + 0.01), 0, 0);
      ml.add(cyl(0.014, 0.75, 6), BK, sx * (SP.HW - 0.06), 1.2, 0.1, 0, 0, 0, false);   // plow markers
      ml.add(sphere(0.045, 8, 6), OR, sx * (SP.HW - 0.06), 1.58, 0.1);
      ml.addT(box(0.36, 0.16, 0.02), m.hazard, sx * (SP.HW - 0.3), 0.58, 0.32, -0.45, 0, 0);
    }
    ml.add(box(0.36, 0.2, 0.16), DK, 0, 0.36, -0.08);                               // swivel
    D.boltLine(ml, [-SP.HW + 0.1, 0.06, 0.225], [SP.HW - 0.1, 0.06, 0.225], 9, 'z', 0.8);
    ml.build(mold);
    plow.add(mold);
    root.add(plow);
    return root;
  }
  rigMore() {
    this.plow = this.part('plow'); this.mold = this.part('mold'); this.spinner = this.part('spinner');
    this.liftRam = new Ram(this.model, 0.06, 0.32, DK);
    this.angRams = [new Ram(this.plow, 0.04, 0.4, Y), new Ram(this.plow, 0.04, 0.4, Y)];
    this.p1 = new THREE.Vector3(); this.p2 = new THREE.Vector3();
  }
  applyPlow() {
    if (!this.plow) return;
    const lift = (this.bladeT ?? 1) * 0.26, a = this.plowA;
    this.plow.position.y = lift;
    this.mold.rotation.y = a;
    const A = this.p1, B = this.p2;
    A.set(0, 0.64, 2.3); B.set(0, 0.98 + lift, 2.42);
    this.liftRam.set(A, B);
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let k = 0; k < 2; k++) {
      const sx = k ? -1 : 1, mx = sx * 0.7, mz = -0.02;
      A.set(sx * 0.34, 0.42, 2.42);
      B.set(mx * ca + mz * sa, 0.36, SP.PZ - mx * sa + mz * ca);
      this.angRams[k].set(A, B);
    }
  }
  animateMore(dt) {
    this.applyPlow();
    this.plowing = Math.max(0, this.plowing - dt);
    if (this.plowing > 0) {
      this.spinner.rotation.y += dt * 16;
      if (this.particles.spawn && Math.random() < 0.85) {
        const p = this.spinner.getWorldPosition(_w);
        const [fx, fz] = this.fwd();
        for (let k = 0; k < 2; k++) {
          const a = Math.random() * TAU;
          this.particles.spawn(1, p.x, p.y, p.z, Math.cos(a) * 1.6 - fx * 0.8, 0.5 + Math.random() * 0.6, Math.sin(a) * 1.6 - fz * 0.8, 0.045, 1.0, SALT, 0, 1, 0.02);
        }
      }
    }
  }
  bladeTo(target, dur) {
    return { k: 'anim', dur, fn(k, dt, s) { if (s.from === undefined) s.from = this.bladeT; this.bladeT = lerp(s.from, target, ease(k)); this.work = 0.4; return 0.45; } };
  }
  angleTo(target, dur) {
    return { k: 'anim', dur, fn(k, dt, s) { if (s.from === undefined) s.from = this.plowA; this.plowA = lerp(s.from, target, ease(k)); this.work = 0.4; return 0.45; } };
  }
  plan(p) {
    const pos = this.root.position;
    let start = null, end;
    if (p.to) { start = p; end = p.to; }
    else {
      let ux = p.x - pos.x, uz = p.z - pos.z;
      const d = Math.hypot(ux, uz);
      if (d < 3) { [ux, uz] = this.fwd(); end = { x: pos.x + ux * 4, z: pos.z + uz * 4 }; }
      else { ux /= d; uz /= d; end = { x: p.x, z: p.z }; if (d > 12) start = { x: p.x - ux * 10, z: p.z - uz * 10 }; }
    }
    this.side = -this.side;
    const steps = [this.bladeTo(1, 0.4)];
    if (start) {
      let dx = end.x - start.x, dz = end.z - start.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      steps.push({ k: 'drive', x: start.x, z: start.z, face: Math.atan2(dx, dz), tol: 0.5 });
    }
    steps.push(this.angleTo(this.side * SP.A, 0.7));
    steps.push(this.bladeTo(0, 0.5));
    steps.push({ k: 'drive', x: end.x, z: end.z, work: true, tool: this.plowTool, speed: 1.2, tol: 0.35 });
    steps.push(this.bladeTo(1, 0.5));
    return steps;
  }
  planArea(poly) { return this.planPasses(poly, SP.HW * 2 * Math.cos(SP.A) * 0.85, { ext0: 0.8, ext1: 0.8 }); }

  // skim the loose top along the blade: a thin even skin under the level of the untouched ground just ahead (so it
  // never digs in), hollows below that level get a little of it, and the rest rolls off the trailing end of the blade
  // into a ridge beside the path. Whatever kind the ground is (sand, gravel, snow), the ridge is that kind.
  plowTool(dt, v, s) {
    if (v <= 1e-4) return 0.6;
    const n = 7, a = this.plowA, ca = Math.cos(a), sa = Math.sin(a);
    const xs = this._px || (this._px = new Float32Array(n)), zs = this._pz || (this._pz = new Float32Array(n)), hs = this._ph || (this._ph = new Float32Array(n));
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const l = -SP.HW + 0.18 + i * (2 * SP.HW - 0.36) / (n - 1);
      const P = this.local(l * ca, SP.PZ + 0.1 - l * sa);
      xs[i] = P.x; zs[i] = P.z; hs[i] = this.ground(P.x, P.z);
      const Q = this.local(l * ca, SP.PZ + 0.75 - l * sa);
      mean += this.ground(Q.x, Q.z);
    }
    mean /= n;
    if (s.level === undefined) s.level = mean;
    s.level += (mean - s.level) * Math.min(1, dt * 0.7);
    const lvl = s.level - SP.SKIM, mo = this.mo;
    let got = 0, mw = 0, gk = 0, km = 0;
    for (let i = 0; i < n; i++) {
      if (!this.sand.inside(xs[i], zs[i], 0.3)) continue;
      const g = this.sand.cutBelow(xs[i], zs[i], 0.24, lvl, SP.CAP - got, mo);
      got += g; mw += g * mo.v;
      if (g > gk) { gk = g; km = mo.mat; }   // the ridge is the kind of the biggest bite (snow stays snow)
    }
    let avail = got;
    const moist = got > 0 ? mw / got : 0;
    for (let i = 0; i < n && avail > 0; i++) {
      if (hs[i] < lvl - 0.015) {
        const put = Math.min((lvl - hs[i]) * 8, avail * 0.4);
        this.sand.addMound(xs[i], zs[i], 0.24, put, moist, km);
        avail -= put;
      }
    }
    if (avail > 0) {
      const sg = a >= 0 ? 1 : -1;
      const W = this.local(sg * (SP.HW * ca + 0.32), SP.PZ - sg * SP.HW * sa - 0.15);
      this.sand.addMound(clamp(W.x, -LIM - 1, LIM + 1), clamp(W.z, -LIM - 1, LIM + 1), 0.34, avail, moist, km);
      if (Math.random() < 0.3) { _w.set(W.x, this.ground(W.x, W.z) + 0.25, W.z); this.particles.trickle(_w, 1, km); }
    }
    this.plowing = 0.4;
    this.work = clamp(0.3 + got / 12, 0.3, 1);
    return 0.7 + 0.3 * clamp(got / 20, 0, 1);
  }
  onStop() {
    const b0 = this.bladeT;
    if (b0 < 0.99) this.steps.push({ k: 'anim', dur: 0.5, fn(k) { this.bladeT = lerp(b0, 1, ease(k)); return 0.4; } });
  }
  onJobDone() { this.plowing = 0; }
}

export const NEW_MACHINES = [LogTruck, RockBreaker, Snowplow];

// ======================================================================================================================
//                                                    The fleet
// ======================================================================================================================
export const MACHINE_CLASSES = { Bulldozer, MotorGrader, WheelLoader, SkidSteer, Backhoe, DumpTruck, MixerTruck, RoadRoller, WaterTruck, FlatbedTruck, LogTruck, RockBreaker, Snowplow };
// the machines that wake up in the sandbox (the excavator and the tower crane are made in main.js)
export const SANDBOX_MACHINES = [Bulldozer, WheelLoader, Backhoe, SkidSteer, MotorGrader, DumpTruck, FlatbedTruck, MixerTruck, WaterTruck, RoadRoller];
// the Nature Preserve's three machines join the fleet in the preserve (?preserve=1); in the sandbox only with the
// hidden test address index.html?newmachines=1
const newMachinesWanted = () => typeof location !== 'undefined' && /[?&](newmachines|preserve)=1\b/.test(location.search || '');

function discsOverlap(a, ah, ax, az, b, bh, bx, bz, margin) {
  for (const [za, ra] of a) for (const [zb, rb] of b) {
    const x1 = ax + Math.sin(ah) * za, z1 = az + Math.cos(ah) * za, x2 = bx + Math.sin(bh) * zb, z2 = bz + Math.cos(bh) * zb;
    if (Math.hypot(x1 - x2, z1 - z2) < ra + rb + margin) return true;
  }
  return false;
}

// One of each machine (of `kinds`), scattered round the sandbox well apart from each other and from `around` (the
// excavator), each facing its own random way. A fresh layout every time the game loads.
export function createFleet({ sand, audio, particles, terrain, fleet = [], dotTexture, around = { x: 0, z: 0 }, kinds }) {
  if (!kinds) kinds = newMachinesWanted() ? [...SANDBOX_MACHINES, ...NEW_MACHINES] : SANDBOX_MACHINES;
  const H = sand.size / 2;
  const placed = [];
  const fits = (S, x, z, heading, gap) => {
    for (const [zo, r] of S.discs) {
      const cx = x + Math.sin(heading) * zo, cz = z + Math.cos(heading) * zo;
      if (Math.abs(cx) > H - r - 1.6 || Math.abs(cz) > H - r - 1.6) return false;
      if (Math.hypot(cx - around.x, cz - around.z) < 3 + gap + r) return false;
      if (sand.sample(sand.w, cx, cz) > 0.02) return false;   // never start in the sea
    }
    for (const q of placed) if (discsOverlap(S.discs, heading, x, z, q.S.discs, q.heading, q.x, q.z, gap)) return false;
    for (const o of fleet) {
      if (!o.root) continue;
      const r = o.radius ?? 1.9;
      for (const [zo, rr] of S.discs) if (Math.hypot(x + Math.sin(heading) * zo - o.root.position.x, z + Math.cos(heading) * zo - o.root.position.z) < r + rr + gap) return false;
    }
    return true;
  };
  const out = [];
  // the biggest machines find room first
  const order = kinds.slice().sort((A, B) => (B.SPEC.radius || 2) - (A.SPEC.radius || 2));
  for (const C of order) {
    const S = C.SPEC;
    let spot = null;
    // wide gaps first (about 6 units between machines), narrowing only if the box gets crowded
    for (const gap of [6, 4.5, 3, 1.5, 0.45]) {
      for (let k = 0; k < 400 && !spot; k++) {
        const x = (Math.random() * 2 - 1) * (H - 3), z = (Math.random() * 2 - 1) * (H - 3);
        const heading = Math.random() * Math.PI * 2;
        if (fits(S, x, z, heading, gap)) spot = { x, z, heading };
      }
      if (spot) break;
    }
    if (!spot) spot = { x: clamp(around.x + 10, -H + 4, H - 4), z: clamp(around.z + 10, -H + 4, H - 4), heading: Math.random() * Math.PI * 2 };
    placed.push({ S, x: spot.x, z: spot.z, heading: spot.heading });
    const mch = new C({ sand, audio, particles, terrain, home: { x: spot.x, z: spot.z, heading: spot.heading }, fleet, dotTexture });
    out.push(mch);
  }
  // keep the tool bar order the same as before
  out.sort((a, b) => kinds.indexOf(a.constructor) - kinds.indexOf(b.constructor));
  for (const m of out) fleet.push(m);
  // the mixer starts with a drum of wet sand, taken thinly and evenly from the sand round its parking spot
  for (const mch of out) if (mch instanceof MixerTruck) mch.selfLoad(MIX_CAP * 0.75);
  // every machine (the excavator and the crane too) drawn in a few draw calls (merge.js)
  for (const m of fleet) if (m.root && !m.merged) m.merged = mergeMachine(m);
  return out;
}

// Merge a machine's parts into a few draw calls, each part still moving on its own (merge.js). Loads and the mixer's
// pour colours change paint as they go, so they keep drawing on their own.
export function mergeMachine(m) {
  const M = mats(), own = new Set([m.loadMesh, m.hload, ...(m.looks || [])].filter(Boolean));
  return mergeRig(m.root, { exclude: (o) => own.has(o) || o.material === M.sand || o.material === M.wet || (LOOKS && LOOKS.includes(o.material)) }) || true;
}

// The model builders and helpers above, for machines that live in files of their own (feller.js): one export, so a
// new machine is built from the very same parts, paints and arm maths as the rest of the fleet.
export const MACHINE_KIT = { CB, mats, rbox, box, cyl, pin, rod, sphere, profile, tube, torus, marker, cab, lamp, stack, precleaner,
  rails, Ram, lampMarker, solve2, poseStep, propsOf, HEFT, AX_X, AX_Y, ease, lerp, clamp, wrapAngle, lerpAngle,
  palette: { Y, YD, DK, BK, ST, RD, WH, OR, BL, GR, CH, AMB, LR, RB } };
