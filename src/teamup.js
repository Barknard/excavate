// Teams and unload points. Machines that work together (team.js, the foreman's haul crews, the feller and its log
// truck) are shown as one team: a soft ring in the team's own colour under every machine of it. A team's loads go to
// its unload point: a flag on a round pad with a tiny picture of the load on it (three little logs, or a sand heap),
// planted by the child (the job ring's flag button, jobring.js) or, while a team works without one, shown at the spot
// the team picked by itself so the child can see where things go. The flag's colour is its team's colour.
//
// Logs laid at an unload point make a neat deck, as at a real landing: side by side, all pointing the same way, the
// line growing one truck load at a time (pileSlots). Sand is tipped on three spots side by side (sandSpots).
//
// API
//   setDrop(m, x, z, { from }) -> the flag, or null when it took the flag away (a tap on m's own flag)
//                                 m.dropAt = { x, z, ux, uz, ax, az, kind: 'logs' | 'sand', v } (u: the way the loads
//                                 come in, from the work; a: across it, the way the logs lie, the hauler parking on
//                                 the -a side of the deck and driving along it). from: where the work is ({ x, z })
//                                 The flag stands where the child tapped; x, z is the load spot just beside it.
//   flagSpot(f) -> { x, z }       where flag f itself stands      aimDrop(f, fx, fz) turns its deck to loads from fx, fz
//   clearDrop(m)                  takes m's flag away
//   dropFor(...ms) -> the first planted flag of these machines, or null
//   showAuto(m, spot) / hideAuto(m) a flag that shows the spot a team picked by itself (m.autoDrop; never used as a
//                                 planted flag)
//   pileSlots(toys, pile, n) -> [{ x, z, yaw }] the next n free places on a log deck at pile { x, z, ax, az }
//   sandSpots(pile, sand) -> three tip spots side by side, for a dump truck's zone
//   teamsOf(fleet) -> [{ key, members: Set }]   who works with whom right now
//   new Teams({ sand, fleet }) .group (add to the scene)  .update(dt) -> true while a flag pops up or a ring appears
// Cost: a look at the fleet five times a second (a handful of machines); rings and flags are a few small meshes.
import * as THREE from 'three';
import { toon } from './toon.js';

const KIND_OF = { feller: 'logs', logtruck: 'logs', excavator: 'sand', backhoe: 'sand', dumptruck: 'sand', loader: 'sand', skidsteer: 'sand' };
// team colours: none of them the paint's orange or the machines' yellow
const COLORS = [0x3f8fc4, 0x8e5cc8, 0x22a39a, 0xe0559b, 0x4f9a35, 0x6d6ad8];
const FLAG_S = 1.5;                // flag size: big enough to spot from the usual camera height
const LOG_GAP = 0.42;              // between logs lying side by side on a deck
const LOAD_N = 5;                  // one truck load (vehicles.js LT_SLOTS)
const GROUPS = [0, 1, -1, 2, -2, 3, -3, 4, -4];   // where each load goes along the line, from the flag out
let flagV = 0;

export function setDrop(m, x, z, { from = null } = {}) {
  const old = m.dropAt;
  if (old) {   // a tap on its own flag (or on its deck): away
    const S = flagSpot(old);
    if (Math.hypot(S.x - x, S.z - z) < 1.8 || Math.hypot(old.x - x, old.z - z) < 1.6) { clearDrop(m); return null; }
  }
  const f = from || (m.area && m.area.info ? (() => { const I = m.area.info(); return { x: I.cx, z: I.cz }; })() : m.root.position);
  const kind = KIND_OF[m.kind] || 'sand';
  m.dropAt = { ...besideFlag(pileAxes(x, z, f.x, f.z, m.heading || 0), kind), kind, v: ++flagV, t: 0 };
  return m.dropAt;
}
// the flag stands where the child tapped; the loads go just beside it (flagSpot is the way back)
function besideFlag(A, kind) {
  const S = flagSpot({ ...A, kind });
  return { ...A, x: 2 * A.x - S.x, z: 2 * A.z - S.z };
}
// turn a flag's deck to face loads coming from (fx, fz), the flag itself staying where it stands
export function aimDrop(f, fx, fz) {
  const S = flagSpot(f);
  Object.assign(f, besideFlag(pileAxes(S.x, S.z, fx, fz), f.kind));
}
// a deck at (x, z) for loads coming from (fx, fz): the line of logs runs along the way in (u), each log lying across
// it (a), so a truck drives in along the line and lays its load beside it without turning by the logs
export function pileAxes(x, z, fx, fz, heading = 0) {
  let ux = x - fx, uz = z - fz;
  const d = Math.hypot(ux, uz);
  if (d < 0.5) { ux = Math.sin(heading); uz = Math.cos(heading); } else { ux /= d; uz /= d; }
  return { x, z, ux, uz, ax: -uz, az: ux };
}
// where the flag itself stands: beside the log deck (the side away from the truck), or just past the sand heaps,
// so the loads never land on it
export function flagSpot(f) {
  if (f.kind === 'logs') return { x: f.x + (f.ax ?? 1) * 2.1, z: f.z + (f.az ?? 0) * 2.1 };
  return { x: f.x + (f.ux ?? 0) * 3.2, z: f.z + (f.uz ?? 1) * 3.2 };
}
export function clearDrop(m) { if (m && m.dropAt) m.dropAt = null; }
export function dropFor(...ms) { for (const m of ms) if (m && m.dropAt) return m.dropAt; return null; }
export function showAuto(m, s) {
  if (!m || !s) return;
  const a = m.autoDrop;
  if (a && Math.hypot(a.x - s.x, a.z - s.z) < 0.5) return;
  m.autoDrop = { x: s.x, z: s.z, ux: s.ux ?? 0, uz: s.uz ?? 1, ax: s.ax ?? 1, az: s.az ?? 0, kind: KIND_OF[m.kind] || 'logs', v: ++flagV, auto: true, t: 0 };
}
export function hideAuto(m) { if (m) m.autoDrop = null; }

// the next n free places on a log deck: groups of a load each along the line (across a), the first at the flag
export function pileSlots(toys, pile, n) {
  const bx = -pile.az, bz = pile.ax, yaw = Math.atan2(-pile.az, pile.ax);   // a log's length runs along its own x
  const all = [];
  for (const g of GROUPS) {
    const free = [];
    for (let j = 0; j < LOAD_N; j++) {
      const o = (g * LOAD_N + j - (LOAD_N - 1) / 2) * LOG_GAP;
      const x = pile.x + bx * o, z = pile.z + bz * o;
      let used = false;
      for (const t of toys) if ((t.st === 'out' || t.st === 'held') && Math.abs(t.x - x) < 0.3 && Math.abs(t.z - z) < 0.3) { used = true; break; }
      if (!used) free.push({ x, z, yaw });
    }
    if (free.length >= n) return free.slice(0, n);   // one load stays together where it can
    all.push(...free);
  }
  return all.slice(0, n);
}
// three tip spots side by side across the way the loads come in (the ones in the sand window, if any are)
export function sandSpots(pile, sand) {
  const bx = pile.ax, bz = pile.az;   // side by side across the way the trucks come in
  const S = [0, 2.4, -2.4].map((o) => ({ x: pile.x + bx * o, z: pile.z + bz * o, cells: null }));
  const In = sand && sand.inside ? S.filter((s) => sand.inside(s.x, s.z, 1.5)) : S;
  return In.length ? In : S;
}

// who works with whom: the feller and its log truck, a digger and the trucks of its crew, a truck and the digger
// filling it, any helper and the machine it helps
export function teamsOf(fleet) {
  const up = new Map();
  const find = (m) => { while (up.get(m) !== m) m = up.get(m); return m; };
  const link = (a, b) => {
    if (!a || !b || a === b || !fleet.includes(a) || !fleet.includes(b)) return;
    if (!up.has(a)) up.set(a, a);
    if (!up.has(b)) up.set(b, b);
    const ra = find(a), rb = find(b);
    if (ra !== rb) up.set(rb, ra);
  };
  const lead = new Map();
  for (const m of fleet) {
    if (m.parked) continue;
    if (m.haul && m.haul.truck && (m.haul.truck.helping === m || m.haul.leg)) { link(m, m.haul.truck); lead.set(m, 3); }
    if (m.job && m.job.mate && !m.job.mate.parked) { link(m.job.mate, m); lead.set(m.job.kind === 'away' ? m.job.mate : m, 2); }
    if (m.helping && !m.helping.parked) link(m.helping, m);
    if (m.haulMate && !m.haulMate.parked) { link(m, m.haulMate); lead.set(m, 2); }
  }
  const groups = new Map();
  for (const m of up.keys()) {
    const r = find(m);
    if (!groups.has(r)) groups.set(r, new Set());
    groups.get(r).add(m);
  }
  const out = [];
  for (const members of groups.values()) {
    if (members.size < 2) continue;
    // the team's key: a machine with a planted flag (so the rings match the flag), else the one that leads it
    let key = null;
    for (const m of members) if (m.dropAt) { key = m; break; }
    if (!key) { let bl = -1; for (const m of members) { const l = lead.get(m) || 0; if (l > bl) { bl = l; key = m; } } }
    out.push({ key, members });
  }
  return out;
}

// ------------------------------------------------------------------ the look
const mats = new Map();
function mat(color, extra) {
  const k = color + (extra ? JSON.stringify(extra) : '');
  if (!mats.has(k)) mats.set(k, toon(color, extra || {}));
  return mats.get(k);
}
let FLAG = null;
function flagTemplate(kind) {
  if (!FLAG) {
    FLAG = {
      pad: new THREE.CylinderGeometry(0.85, 0.92, 0.07, 28),
      rim: new THREE.TorusGeometry(0.88, 0.05, 6, 32).rotateX(Math.PI / 2),
      pole: new THREE.CylinderGeometry(0.06, 0.065, 2.1, 8),
      knob: new THREE.SphereGeometry(0.09, 10, 8),
      cloth: (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(1.15, -0.38); s.lineTo(0, -0.8); s.lineTo(0, 0); return new THREE.ShapeGeometry(s); })(),
      log: new THREE.CylinderGeometry(0.11, 0.11, 0.8, 10).rotateZ(Math.PI / 2),
      end: new THREE.CylinderGeometry(0.095, 0.095, 0.82, 10).rotateZ(Math.PI / 2),
      heap: new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    };
  }
  return FLAG;
}
function makeFlag(kind, color) {
  const F = flagTemplate(kind), g = new THREE.Group();
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const light = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55).getHex();
  add(F.pad, mat(light), 0, 0.035, 0).castShadow = false;
  add(F.rim, mat(color), 0, 0.07, 0).castShadow = false;
  add(F.pole, mat(0xf1efe8), -0.62, 1.05, 0);
  add(F.knob, mat(color), -0.62, 2.13, 0);
  const cl = add(F.cloth, mat(color, { side: THREE.DoubleSide }), -0.6, 2.05, 0);
  cl.name = 'cloth';
  if (kind === 'logs') {
    for (const [x, y, z] of [[0.08, 0.18, -0.13], [0.08, 0.18, 0.13], [0.08, 0.37, 0]]) {
      add(F.log, mat(0x8a5a2b), x, y, z);
      add(F.end, mat(0xe7c28a), x, y, z).scale.set(1, 0.9, 0.9);
    }
  } else add(F.heap, mat(0xe3c286), 0.12, 0.07, 0).scale.set(1, 0.75, 1);
  return g;
}

export class Teams {
  constructor({ sand, fleet }) {
    this.sand = sand; this.fleet = fleet;
    this.group = new THREE.Group(); this.group.name = 'teams';
    this.t = 0;
    this.colorOf = new Map(); this.next = 0;
    this.rings = new Map();      // machine -> ring mesh
    this.flags = new Map();      // flag record -> its group
    this.teams = [];
    this.ringGeo = new THREE.RingGeometry(0.86, 1.0, 40).rotateX(-Math.PI / 2);
    this.stats = { teams: 0, flags: 0 };
  }
  color(m) {
    if (!this.colorOf.has(m)) this.colorOf.set(m, COLORS[this.next++ % COLORS.length]);
    return this.colorOf.get(m);
  }
  update(dt) {
    let changed = false;
    this.t -= dt;
    if (this.t <= 0) { this.t = 0.2; changed = this.look(); }
    // rings follow their machines; a fresh flag pops up (a little overshoot), then stays still
    for (const [m, r] of this.rings) {
      const p = m.root.position;
      r.position.set(p.x, p.y + 0.06, p.z);
    }
    for (const [f, g] of this.flags) {
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt * 2.2);
        const k = f.t, s = k < 0.7 ? k / 0.7 * 1.15 : 1.15 - (k - 0.7) / 0.3 * 0.15;
        g.scale.setScalar(Math.max(0.01, s) * FLAG_S);
        changed = true;
      }
    }
    return changed;
  }
  // five times a second: who is on a team, and which flags stand
  look() {
    let changed = false;
    this.teams = teamsOf(this.fleet);
    const want = new Map();
    for (const T of this.teams) {
      const c = this.color(T.key);
      for (const m of T.members) want.set(m, c);
    }
    for (const [m, r] of this.rings) if (!want.has(m) || r.userData.c !== want.get(m)) { this.group.remove(r); this.rings.delete(m); changed = true; }
    for (const [m, c] of want) {
      if (this.rings.has(m)) continue;
      const r = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      const s = (m.radius || 1.8) + 0.35;
      r.scale.set(s, 1, s); r.renderOrder = 2; r.userData.c = c;
      this.group.add(r); this.rings.set(m, r); changed = true;
    }
    this.stats.teams = this.teams.length;
    // flags: every planted one, and an auto one only while its machine is on a team (and has no planted flag)
    const live = new Map();
    for (const m of this.fleet) {
      const team = this.teams.find((T) => T.members.has(m));
      if (m.dropAt) live.set(m.dropAt, team ? this.color(team.key) : this.color(m));
      else if (m.autoDrop && team && !dropForTeam(team)) live.set(m.autoDrop, this.color(team.key));
    }
    for (const [f, g] of this.flags) if (!live.has(f) || g.userData.c !== live.get(f)) { this.group.remove(g); this.flags.delete(f); changed = true; }
    for (const [f, c] of live) {
      let g = this.flags.get(f);
      if (!g) {
        g = makeFlag(f.kind, c); g.userData.c = c;
        g.scale.setScalar(f.t >= 1 ? FLAG_S : 0.01);
        this.group.add(g); this.flags.set(f, g); changed = true;
      }
      const ry = Math.atan2(f.ux ?? f.ax, f.uz ?? f.az) + Math.PI / 2;   // the cloth points the way the loads go
      if (g.rotation.y !== ry) { g.rotation.y = ry; changed = true; }
      const S = flagSpot(f), y = this.sand.heightAt(S.x, S.z);
      if (Math.abs(g.position.y - y) > 0.01 || g.position.x !== S.x || g.position.z !== S.z) { g.position.set(S.x, y, S.z); changed = true; }
    }
    this.stats.flags = this.flags.size;
    return changed;
  }
}
function dropForTeam(T) { for (const m of T.members) if (m.dropAt) return m.dropAt; return null; }
