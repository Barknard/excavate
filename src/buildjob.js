// Quick build with the real machines: the job. The plan (buildplan.js) shows on the sand as a soft ghost; then the
// fleet builds it part by part, through the same orders a child gives them (shared Machine API, vehicles.js head):
//   dig      the excavator and the backhoe dig the too-high cells (workArea); a dump truck they call over carries the
//            sand to the scene's "pile here" cells (its dumpZone), or it goes beside the hole
//   fill     a wheel loader or skid steer scoops sand from outside the scene and tips it on the too-low cells
//   bring    the dump truck brings loads to the too-low cells (it calls a free digger to fill it)
//   push     the bulldozer: passes round a lake's rim, or up a hill from all sides
//   grade    the grader levels a road or a ramp (and its passes lay soil), or cuts the path up a hill
//   roll     the roller packs the road (the ground becomes gravel where it rolls)
//   water    the water truck sprays a lake full (helped along so it fills in a minute or two)
//   pour     the cement mixer pours wet sand for a castle's towers
//   props    the flatbed brings rocks and a log, the crane sets each one down where the plan says
//   spring, trees   water wells up at the top of a stream; trees and bushes grow in a meadow
// Parts wait for the parts they need (the lake is filled once it is dug). A part with no machine free for a while,
// or one that stops making progress, is skipped, so a build always ends (in about two to five minutes).
//
//   new BuildWork(host)    host: the Builder (build.js): sand, extras, fleet, audio, group, camera, canvas,
//                          plant(k, x, z, size), spring(x, z, rate, secs), toys, onChange(id | null)
//   .start(id, area) -> true     .cancel()     .release(m, keepChild)     .update(dt) -> true while it runs
//   .id (the scene being built, or null)
//
// A machine the child takes over (gives an order, or presses its stop sign) drops its build orders and is left alone
// for the rest of the build. The ghost's cells fade as they are done; a soft chime when the whole scene is done.
import * as THREE from 'three';
import { Region, CELL } from './region.js';
import { isFree, areasOf, sourceSpot } from './team.js';
import { makePlan, Ghost, RECIPES, Z, TOL } from './buildplan.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const MEASURE = { dig: 1, spoil: 1, fill: 1, bring: 1, water: 1 };
const PASSES = { push: 1, grade: 1, roll: 1, pour: 1 };
const WAIT_MAX = 18;      // seconds a part waits for a machine before it is skipped
const STALL = 40;         // seconds without progress before a part gives up
const CORE = { lake: 6.5, hill: 5.5, castle: 7, quarry: 5.5 };   // how far a scene's middle stays from the crane's base
const ALL_MAX = 330;      // seconds the whole build may take
const KEEP_FRAC = { dig: 0.12, fill: 0.22, bring: 0.22 };   // what may be left undone when a part ends
const PAINT_R = { push: 1.3, grade: 1.25, roll: 1.05, pour: 1.2 };

function quiet(reg) {
  if (!reg) return reg;
  for (const c of reg.list) { reg.want[c] = 0; reg.cur[c] = 0; }
  reg.easing = false; reg.fadeV++;
  return reg;
}
function regionOf(size, cells) {
  const r = new Region(size);
  for (const c of cells) r.add(c);
  r.version++;
  return quiet(r);
}
function kick(m) {
  m.idle = 0;
  if (m.state === 'asleep' || m.state === 'sleeping') m.wake();
  else if (m.state === 'ready' && typeof m.nextOrder === 'function') m.nextOrder();
}

export class BuildWork {
  constructor(host) {
    this.host = host;
    this.J = null;
    this.xBtn = null;
    this._v = new THREE.Vector3();
  }
  get id() { return this.J && !this.J.ending ? this.J.id : null; }
  get active() { return !!this.J; }

  // ------------------------------------------------------------------ start
  start(id, area) {
    const H = this.host, sand = H.sand;
    if (this.J) this.cancel();
    const recipe = RECIPES[id];
    if (!recipe) return false;
    // a lake, hill, castle or quarry has its middle shifted off the crane's base (no crane standing in the lake,
    // and the fleet is not wedged against it)
    const crane = H.fleet.find((m) => m.kind === 'crane' && m.home), core = CORE[id];
    if (crane && core) {
      const hx = crane.home.x, hz = crane.home.z, ox = area.x - hx, oz = area.z - hz, d = Math.hypot(ox, oz);
      if (d < core) area = { ...area, x: hx + (d > 0.01 ? ox / d : -1) * core, z: hz + (d > 0.01 ? oz / d : 0) * core };
    }
    let seed = (Math.random() * 2147483646 + 1) | 0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const P = makePlan(sand, id, area, rnd);
    if (!P || !P.list.length) return false;
    const RN = P.RN;
    // the plan's sand cells grouped by work-area cell (for laying ground where a machine passes)
    const cnt = new Int32Array(RN * RN + 1);
    for (let c = 0; c < P.N; c++) cnt[P.rc[c] + 1]++;
    for (let q = 1; q <= RN * RN; q++) cnt[q] += cnt[q - 1];
    const ord = new Int32Array(P.N), fillAt = cnt.slice(0, RN * RN);
    for (let c = 0; c < P.N; c++) ord[fillAt[P.rc[c]]++] = c;
    const J = this.J = {
      id, P, t: 0, tick: 0, parts: [], owner: new Map(), claimed: new Set(), ending: false, endT: 0,
      start: cnt, ord, painted: new Uint8Array(P.N), wave: [], props: [], toysMade: [], dirty: null,
      sceneReg: regionOf(sand.size, P.list), measureAt: 0, refresh: false,
    };
    const sc = P.sc;
    for (const def of recipe) {
      const p = { id: def.id, kind: def.kind, def, cells: [], state: 'wait', machines: [], helpers: [], t: 0, waitT: 0, gainT: 0, nDone: 0, best: 0, round: 0, issued: false };
      if (def.zones) p.cells = P.cells(def.zones, def.kind === 'dig' ? 'cut' : def.kind === 'water' ? 'water' : (def.sel || 'all'));
      else if (def.kind === 'props') {
        for (const [k, a, b] of sc.props || []) { const [x, z] = P.toWorld(a, b); if (sand.inside(x, z, 1.2)) p.cells.push(...this.disc(x, z, 0.75)); J.props.push({ k, x, z, toy: null, st: 'new' }); }
      } else if (def.kind === 'trees') {
        p.trees = [];
        for (const [k, a, b, s] of sc.trees || []) { const [x, z] = P.toWorld(a, b); if (sand.inside(x, z, 1)) { p.trees.push({ k, x, z, s }); p.cells.push(...this.disc(x, z, k === 'tree' ? 0.9 : 0.7)); } }
      } else if (def.kind === 'spring' && sc.spring) {
        const [x, z] = P.toWorld(sc.spring.a, sc.spring.b);
        p.spring = { x, z, rate: sc.spring.rate, secs: sc.spring.secs };
        p.cells.push(...this.disc(x, z, 0.8));
      }
      p.cells = [...new Set(p.cells)];
      p.pos = new Int32Array(RN * RN);
      p.cells.forEach((c, q) => { p.pos[c] = q + 1; });
      p.done = new Uint8Array(p.cells.length);
      if (def.kind === 'water') {
        // how much water the lake holds (in the sand's cell-height units), so the truck can be helped along
        let need = 0;
        for (let c = 0; c < P.N; c++) if (P.W[c] > -1e9) need += Math.max(0, P.W[c] - P.hT[c]);
        p.need = need; p.added = 0;
        p.wreg = regionOf(sand.size, p.cells);
      }
      if (!p.cells.length && def.kind !== 'spoil') p.state = 'done';
      J.parts.push(p);
    }
    for (const p of J.parts) if (p.kind === 'spoil') p.of = J.parts.find((q) => q.id === p.def.of) || null;
    // the ghost
    J.ghost = new Ghost(P, J.parts);
    H.group.add(J.ghost.mesh);
    J.refresh = true;
    if (H.onChange) H.onChange(id);
    this.showX(true);
    return true;
  }

  // the work-area cells within r of (x, z)
  disc(x, z, r) {
    const out = [], reg = this.J ? this.J.sceneReg : new Region(this.host.sand.size), n = reg.n, half = reg.half;
    for (let j = Math.floor((z - r + half) / CELL); j <= Math.floor((z + r + half) / CELL); j++) for (let i = Math.floor((x - r + half) / CELL); i <= Math.floor((x + r + half) / CELL); i++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      if (Math.hypot((i + 0.5) * CELL - half - x, (j + 0.5) * CELL - half - z) <= r + CELL * 0.5) out.push(j * n + i);
    }
    return out;
  }

  // ------------------------------------------------------------------ machines
  // a machine this part may use: free (nothing to do, no team, no area), not parked, not taken over by the child
  usable(m) {
    const J = this.J;
    if (!m || !m.root || J.claimed.has(m) || J.owner.has(m)) return false;
    return isFree(m);
  }
  pick(kinds, n, near) {
    const out = [], fleet = this.host.fleet;
    for (const k of kinds) {
      if (out.length >= n) break;
      let best = null, bd = Infinity;
      for (const m of fleet) {
        if (m.kind !== k || out.includes(m) || !this.usable(m)) continue;
        const d = Math.hypot(m.root.position.x - near.x, m.root.position.z - near.z);
        if (d < bd) { bd = d; best = m; }
      }
      if (best) out.push(best);
    }
    return out;
  }
  own(m, p) { this.J.owner.set(m, p); if (!p.machines.includes(m)) p.machines.push(m); }
  // m's orders and job that belong to this build (or to part p)
  mine(o, p) { return !!o && !!o.build && (!p || o.build === p); }
  busyWith(m, p) {
    if (this.mine(m.target, p) || this.mine(m.queued, p)) return true;
    if (m.orders) for (const o of m.orders) if (this.mine(o, p)) return true;
    if (m.job && m.job.build === p) return true;
    if (m.task && m.task === p.craneTask) return true;
    return false;
  }
  // give orders to m through fn(); whatever it queued (or started) is tagged as part p's
  tagged(m, p, fn) {
    const before = new Set(m.orders || []), t0 = m.target, q0 = m.queued;
    const ok = fn();
    for (const o of m.orders || []) if (!before.has(o)) o.build = p;
    if (m.target && m.target !== t0) m.target.build = p;
    if (m.queued && m.queued !== q0) m.queued.build = p;
    return ok;
  }
  // the queued orders of part p go (the one under way finishes)
  trim(m, p) {
    if (m.orders) for (let i = m.orders.length - 1; i >= 0; i--) if (m.orders[i].build === p) m.orders.splice(i, 1);
  }
  // take m's build orders away. hard: a build order under way stops (tidily) too
  strip(m, hard) {
    if (m.kind === 'crane' && !this.J.claimed.has(m)) return;   // it sets down what it holds, then it is free
    if (m.orders) for (let i = m.orders.length - 1; i >= 0; i--) if (this.mine(m.orders[i])) m.orders.splice(i, 1);
    if (m.queued && this.mine(m.queued)) m.queued = null;
    const j = m.job;
    if (j && j.build) {
      if (j.kind === 'bring' && m.dumpZone) {
        m.dumpZone = m.dumpZone.filter((z) => !z.build);
        j.build = null;
        j.left = Math.min(j.left, m.dumpZone.length);
        if (!m.dumpZone.length && hard) m.stopNow();
      } else if (hard) m.stopNow();
      else j.build = null;
    }
    if (hard && this.mine(m.target) && typeof m.stopNow === 'function') {
      const keep = (m.orders || []).slice();
      m.stopNow();
      if (keep.length && m.orders) { m.orders.push(...keep.filter((o) => !m.orders.includes(o))); kick(m); }
    }
  }
  // the child took m over (gave it an order, or pressed its stop sign): it drops its build work and is left alone
  release(m, keepChild = true) {
    const J = this.J;
    if (!J || !m) return;
    J.claimed.add(m);
    const p = J.owner.get(m);
    J.owner.delete(m);
    if (p) p.machines = p.machines.filter((q) => q !== m);
    if (m.kind === 'crane') { for (const pr of J.props) if (pr.crane === m) pr.crane = null; }
    this.strip(m, true);
    if (!keepChild && m.orders) m.orders.length = 0;
  }

  // ------------------------------------------------------------------ parts
  depsDone(p) {
    // a part that is nearly done (only its last orders under way) lets the next ones start
    for (const id of p.def.after || []) { const q = this.J.parts.find((r) => r.id === id); if (q && q.state !== 'done' && q.state !== 'skip' && !q.trimmed) return false; }
    return true;
  }
  centre(cells) {
    const reg = this.J.sceneReg; let x = 0, z = 0;
    for (const c of cells) { x += reg.cx(c); z += reg.cz(c); }
    return cells.length ? { x: x / cells.length, z: z / cells.length } : { x: this.J.P.cx, z: this.J.P.cz };
  }
  left(p) { const out = []; for (let q = 0; q < p.cells.length; q++) if (!p.done[q]) out.push(p.cells[q]); return out; }

  finishPart(p, state = 'done') {
    const J = this.J;
    if (p.state === 'done' || p.state === 'skip') return;
    p.state = state;
    for (const m of p.machines) { this.strip(m, true); J.owner.delete(m); }
    for (const m of p.helpers) { if (J.owner.get(m) === p) { this.strip(m, false); J.owner.delete(m); } }
    p.machines = []; p.helpers = [];
    if (p.def.kinds) this.queueGround(p.def.kinds);
    if (PASSES[p.kind] || p.kind === 'water' || p.kind === 'props' || p.kind === 'trees' || p.kind === 'spring') p.done.fill(1);
    J.refresh = true;
  }

  // a part's machines: start it, keep its machines busy, end it
  runPart(p, dt) {
    const J = this.J, d = p.def;
    if (p.state === 'done' || p.state === 'skip') return;
    if (p.kind === 'spoil') { if (!p.of || p.of.state === 'done' || p.of.state === 'skip') { p.state = 'done'; J.refresh = true; } return; }
    if (p.state === 'wait') {
      if (!this.depsDone(p)) return;
      if (p.kind === 'spring') { this.host.spring(p.spring.x, p.spring.z, p.spring.rate, p.spring.secs); this.finishPart(p); return; }
      if (p.kind === 'trees') { p.state = 'run'; p.next = 0; p.tt = 0; return; }
      if (p.kind === 'props') { p.state = 'run'; p.t = 0; p.gainT = 0; return; }
      if (!this.host.fleet.some((m) => d.machines.includes(m.kind) && !m.parked)) { this.finishPart(p, 'skip'); return; }
      const got = this.pick(d.machines, d.n || 1, this.centre(p.cells.length ? p.cells : J.P.list));
      if (!got.length) { p.waitT += dt; if (p.waitT > WAIT_MAX) this.finishPart(p, 'skip'); return; }
      p.state = 'run'; p.t = 0; p.gainT = 0;
      if (p.kind === 'water') {
        // the water the hole as it was really dug holds (deeper or shallower than the plan)
        const P = J.P, s = this.host.sand;
        let need = 0;
        for (let c = 0; c < P.N; c++) if (P.W[c] > -1e9) need += Math.max(0, P.W[c] - s.h[P.idx[c]] - s.w[P.idx[c]]);
        p.need = need; p.added = 0;
      }
      for (const m of got) this.own(m, p);
      this.firstIssue(p);
      return;
    }
    // running
    p.t += dt;
    if (p.kind === 'trees') { this.runTrees(p, dt); return; }
    if (p.kind === 'props') { this.runProps(p, dt); return; }
    // machines taken over or parked are gone from the part
    p.machines = p.machines.filter((m) => J.owner.get(m) === p && !m.parked && !m.parkWanted);
    // progress: cells done, or orders worked off (a machine driving a long way to its first pass is not stuck)
    let left = 0;
    for (const m of p.machines) { if (m.orders) for (const o of m.orders) if (o.build === p) left++; if (this.mine(m.target, p)) left++; }
    if (p.nDone > p.best || left < (p.left ?? Infinity)) { p.best = Math.max(p.best, p.nDone); p.gainT = p.t; }
    p.left = left;
    const over = p.t > (d.budget || 150) || p.t - p.gainT > STALL;
    const rem = p.cells.length - p.nDone;
    if (MEASURE[p.kind] && p.kind !== 'water') {
      const keep = Math.max(2, Math.round(p.cells.length * (KEEP_FRAC[p.kind] || 0.15)));
      const busy = p.machines.filter((m) => this.busyWith(m, p));
      if (over || (rem <= keep && !busy.length)) { this.finishPart(p, rem <= keep ? 'done' : 'skip'); return; }
      // nearly there: what is under way finishes, the rest of the queued orders go
      if (rem <= keep) { if (!p.trimmed) { p.trimmed = true; for (const m of busy) this.trim(m, p); } return; }
      // an idle machine gets the cells still to do that nobody else is working on
      for (const m of p.machines) if (!busy.includes(m) && (m.state === 'ready' || m.state === 'asleep')) this.issue(p, m, busy);
      if (!p.machines.length) {
        const got = this.pick(d.machines, 1, this.centre(this.left(p)));
        if (got.length) { this.own(got[0], p); this.issue(p, got[0], busy); }
        else if ((p.lonely = (p.lonely || 0) + dt) > WAIT_MAX) this.finishPart(p, 'skip');
      }
      return;
    }
    if (p.kind === 'water') {
      const full = p.nDone >= p.cells.length * 0.85 || p.added >= p.need * 1.6;
      const busy = p.machines.some((m) => this.busyWith(m, p));
      if (full || over) { this.finishPart(p, 'done'); return; }
      if (!busy) {
        if (!p.machines.length || p.round >= 4) { this.finishPart(p, 'done'); return; }
        for (const m of p.machines) this.issue(p, m, []);
      }
      return;
    }
    // passes: one go each, then the part is done
    const busy = p.machines.some((m) => this.busyWith(m, p));
    if (over || !busy || !p.machines.length) this.finishPart(p, 'done');
  }

  firstIssue(p) {
    const ms = p.machines;
    if (ms.length > 1 && MEASURE[p.kind]) {
      // split the cells along the long way between the machines, each taking the half nearer to it
      const cells = this.left(p), reg = this.J.sceneReg;
      const I = regionOf(reg.size, cells).info();
      const s = (c) => (reg.cx(c) - I.cx) * I.ax + (reg.cz(c) - I.cz) * I.az;
      cells.sort((a, b) => s(a) - s(b));
      const k = Math.ceil(cells.length / ms.length), chunks = [];
      for (let q = 0; q < ms.length; q++) chunks.push(cells.slice(q * k, (q + 1) * k));
      const left = ms.slice();
      for (const ch of chunks) {
        if (!ch.length || !left.length) continue;
        const c = this.centre(ch);
        left.sort((a, b) => Math.hypot(a.root.position.x - c.x, a.root.position.z - c.z) - Math.hypot(b.root.position.x - c.x, b.root.position.z - c.z));
        this.issue(p, left.shift(), [], ch);
      }
      return;
    }
    for (const m of ms) this.issue(p, m, []);
  }

  // orders for m in part p. others: machines of the part busy elsewhere (their cells are left to them)
  issue(p, m, others, cells = null) {
    const J = this.J, sand = this.host.sand, size = sand.size, d = p.def;
    p.round++;
    if (!cells) {
      cells = this.left(p);
      for (const o of others) if (o.area) cells = cells.filter((c) => !o.area.on[c] || o.area.want[c] < 0.5);
    }
    if (!cells.length) return false;
    const reg = regionOf(size, cells);
    switch (p.kind) {
      case 'dig': {
        const ok = this.tagged(m, p, () => m.workArea(reg));
        if (!ok) return false;
        quiet(m.area);
        m.keepClear = regionOf(size, J.P.cells(d.zones, 'all'));   // never pour the sand back into the hole
        this.spoilTo(p, m);
        return true;
      }
      case 'fill': return this.fillOrders(p, m, reg);
      case 'bring': {
        if (typeof m.bring !== 'function') return false;
        const zone = reg.cover(2.2, 6, 1.0);
        reg.assign(zone);
        for (const z of zone) z.build = p;
        m.area = regionOf(size, J.P.list);   // the whole scene: the truck's friend never digs the sand inside it
        this.tagged(m, p, () => m.bring(zone, clamp(zone.length, 1, 3), true));
        if (m.job) m.job.build = p;
        return true;
      }
      case 'water': return this.waterOrders(p, m, reg);
      case 'push': if (d.how === 'ring') return this.ringOrders(p, m); if (d.how === 'inward') return this.inwardOrders(p, m); break;
      case 'grade': if (d.how === 'spiral') return this.spiralOrders(p, m); break;
      default: break;
    }
    // grade (area), roll, pour: the machine's own passes over the cells
    const all = regionOf(size, p.cells);
    const ok = this.tagged(m, p, () => m.workArea(all));
    if (ok) quiet(m.area);
    return ok;
  }

  // a digger's helper truck takes the sand to the scene's "pile here" cells instead of away
  spoilTo(p, m) {
    const sp = this.J.parts.find((q) => q.kind === 'spoil' && q.of === p);
    const t = m.haulMate;
    if (!sp || !t || !t.job || t.job.kind !== 'away') return;
    const cells = this.left(sp);
    if (cells.length < 2) return;
    const reg = regionOf(this.host.sand.size, cells), zone = reg.cover(2.0, 6, 0.5);
    if (!zone.length) return;
    t.dumpZone = zone.map((z) => ({ x: z.x, z: z.z, cells: null })); t.dumpNext = 0;
    t.job.build = p;
    this.J.owner.set(t, p);
    if (!p.helpers.includes(t)) p.helpers.push(t);
  }

  // loader or skid steer: one bucketful from outside the scene onto each part of the cells
  fillOrders(p, m, reg) {
    const J = this.J, sand = this.host.sand;
    const drops = reg.cover(m.kind === 'skidsteer' ? 1.4 : 2.0, 6, 0.6);
    reg.assign(drops);
    const avoid = areasOf(this.host.fleet); avoid.push(J.sceneReg);
    const used = [], made = [];
    // no scooping on the crane's raised pad (machines wedge there): shun points ring its base
    const cr = this.host.fleet.find((q) => q.kind === 'crane' && q.home), near = [];
    if (cr) { near.push({ x: cr.home.x, z: cr.home.z }); for (let k = 0; k < 6; k++) near.push({ x: cr.home.x + 3 * Math.cos(k * TAU / 6), z: cr.home.z + 3 * Math.sin(k * TAU / 6) }); }
    const trips = drops.length < 3 ? 2 : 1;
    for (const dr of drops) for (let k = 0; k < trips; k++) {
      const s = sourceSpot(sand, this.host.fleet, dr.x, dr.z, { r0: 3.2, r1: 13, step: 0.75, avoid, keep: [m], shun: near.length ? used.concat(near) : used });
      if (!s) continue;
      used.push(s);
      const [x, z] = m.clampXZ(s.x, s.z, 0.5);
      const o = new THREE.Vector3(x, sand.heightAt(x, z), z);
      o.order = true; o.fill = true; o.area = true; o.build = p;
      const [dx, dz] = m.clampXZ(dr.x, dr.z, 0.5);
      o.dumpAt = { x: dx, z: dz };
      if (dr.cells) o.cells = dr.cells;
      made.push(o);
    }
    if (!made.length) return false;
    m.area = reg;
    m.orders.push(...made);
    kick(m);
    return true;
  }

  // orders that drive from (x, z) to `to` with the machine's tool down (bulldozer, grader)
  passOrders(p, m, passes) {
    const sand = this.host.sand, out = [];
    for (const [a, b] of passes) {
      const [x, z] = m.clampXZ(a[0], a[1], 0.5), [tx, tz] = m.clampXZ(b[0], b[1], 0.5);
      if (Math.hypot(tx - x, tz - z) < 1.2) continue;
      const o = new THREE.Vector3(x, sand.heightAt(x, z), z);
      o.order = true; o.area = true; o.build = p; o.to = { x: tx, z: tz };
      out.push(o);
    }
    if (!out.length) return false;
    m.area = regionOf(sand.size, p.cells);
    // in this order (each pass starts where it is easiest to reach from the last): only the first may be picked nearest
    m.orders.push(...out);
    kick(m);
    return true;
  }
  ringOrders(p, m) {
    const P = this.J.P, pts = P.sc.ring ? P.sc.ring(1.18) : [];
    if (pts.length < 3) return false;
    const w = pts.map(([a, b]) => P.toWorld(a, b)), passes = [];
    // start at the point nearest the bulldozer, all the way round
    const pos = m.root.position;
    let k0 = 0, bd = Infinity;
    w.forEach(([x, z], k) => { const dd = Math.hypot(x - pos.x, z - pos.z); if (dd < bd) { bd = dd; k0 = k; } });
    for (let q = 0; q < w.length; q++) passes.push([w[(k0 + q) % w.length], w[(k0 + q + 1) % w.length]]);
    return this.passOrders(p, m, passes);
  }
  inwardOrders(p, m) {
    const hl = this.J.P.sc.hill;
    if (!hl) return false;
    const P = this.J.P, [hx, hz] = P.toWorld(hl.x, hl.z), passes = [], a0 = Math.random() * TAU;
    for (let q = 0; q < 6; q++) {
      const a = a0 + q * TAU / 6 * (q % 2 ? 1 : 1) + (q % 2) * Math.PI;   // across and back, so it never drives far
      passes.push([[hx + Math.cos(a) * (hl.R + 0.4), hz + Math.sin(a) * (hl.R + 0.4)], [hx + Math.cos(a) * hl.R * 0.38, hz + Math.sin(a) * hl.R * 0.38]]);
    }
    return this.passOrders(p, m, passes);
  }
  spiralOrders(p, m) {
    const P = this.J.P, pts = P.sc.spiral ? P.sc.spiral(2.6) : [];
    const w = pts.map(([a, b]) => P.toWorld(a, b)), passes = [];
    for (let q = 0; q + 1 < w.length && passes.length < 8; q++) passes.push([w[q], w[q + 1]]);
    return this.passOrders(p, m, passes);
  }
  waterOrders(p, m) {
    // stops round the shore (just outside the water), starting on the truck's side
    const sand = this.host.sand, W = p.wreg, I = W.info(), out = [], spots = [];
    const a0 = Math.atan2(m.root.position.z - I.cz, m.root.position.x - I.cx);
    for (let k = 0; k < 4; k++) {
      const a = a0 + k * TAU / 4, ux = Math.cos(a), uz = Math.sin(a);
      let r = 0;
      while (r < 20 && W.contains(I.cx + ux * r, I.cz + uz * r, 0)) r += 0.25;
      spots.push({ x: I.cx + ux * (r + 1.6), z: I.cz + uz * (r + 1.6) });
    }
    for (const s of spots) {
      const [x, z] = m.clampXZ(s.x, s.z, 0.5);
      const o = new THREE.Vector3(x, sand.heightAt(x, z), z);
      o.order = true; o.area = true; o.build = p;
      out.push(o);
    }
    if (!out.length) return false;
    m.area = regionOf(sand.size, p.cells);
    m.orders.push(...out);
    kick(m);
    return true;
  }

  // ------------------------------------------------------------------ props, trees
  runProps(p, dt) {
    const J = this.J, H = this.host, sand = H.sand, ex = H.extras;
    const fleet = H.fleet, crane = fleet.find((m) => m.kind === 'crane' && typeof m.loadOnto === 'function') || null;
    const over = p.t > (p.def.budget || 150);
    if (!ex || !ex.addToy || !J.props.length) { this.finishPart(p); return; }
    if (p.stage === undefined) {
      // the flatbed brings them (they ride on its deck); without one they are set out by the crane's foot
      const fb = this.pick(['flatbed'], 1, { x: J.P.cx, z: J.P.cz })[0];
      p.stage = 'bring';
      const lim = sand.size / 2 - 1;
      if (fb && fb.deckSpot) {
        this.own(fb, p);
        for (const pr of J.props) {
          const t = ex.addToy(pr.k, fb.root.position.x, fb.root.position.z, fb.root.position.y + 1.5, Math.random() * TAU, 'out');
          J.toysMade.push(t); pr.toy = t;
          const q = fb.deckSpot(t);
          if (q) { t.x = q.x; t.y = q.y; t.z = q.z; t.obj.position.copy(q); }
          if (!q || !fb.takeProp(t)) {   // no room on the deck: it waits by the crane's foot instead
            const [x, z] = this.besideCrane(crane, pr);
            t.x = clamp(x, -lim, lim); t.z = clamp(z, -lim, lim); t.y = sand.heightAt(t.x, t.z) + 0.8; t.obj.position.set(t.x, t.y, t.z);
          }
        }
        // where to tip: on the outside edge of the scene, between where the rocks go
        let x = 0, z = 0; for (const pr of J.props) { x += pr.x; z += pr.z; }
        x /= J.props.length; z /= J.props.length;
        let ux = x - J.P.cx, uz = z - J.P.cz; const dl = Math.hypot(ux, uz) || 1; ux /= dl; uz /= dl;
        const r = Math.max(...J.props.map((pr) => (pr.x - J.P.cx) * ux + (pr.z - J.P.cz) * uz)) + 1.6;
        const tip = new THREE.Vector3(J.P.cx + ux * r, 0, J.P.cz + uz * r);
        this.tagged(fb, p, () => fb.command(tip));
      } else {
        for (const pr of J.props) {
          const [x, z] = crane ? this.besideCrane(crane, pr) : [pr.x, pr.z];
          const t = ex.addToy(pr.k, clamp(x, -lim, lim), clamp(z, -lim, lim), sand.heightAt(clamp(x, -lim, lim), clamp(z, -lim, lim)) + 0.8, Math.random() * TAU, 'out');
          J.toysMade.push(t); pr.toy = t;
        }
      }
      return;
    }
    if (p.stage === 'bring') {
      const fb = p.machines.find((m) => m.kind === 'flatbed');
      if (fb && this.busyWith(fb, p) && !over) return;
      if (fb) { J.owner.delete(fb); p.machines = p.machines.filter((m) => m !== fb); }
      p.stage = 'place'; p.gainT = p.t;
    }
    // the crane sets each one down where the plan says (one at a time); out of its reach they stay where they are
    const pr = J.props.find((q) => q.st !== 'placed' && q.st !== 'skip');
    if (!pr || over) { for (const q of J.props) if (q.st !== 'placed') q.st = 'skip'; this.finishPart(p); return; }
    const t = pr.toy;
    if (!t || t.st === 'gone' || t.st === 'buried') { pr.st = 'skip'; return; }
    if (t.st === 'ride') { if (p.t - p.gainT > 25) pr.st = 'skip'; return; }   // still on the deck (the truck got stuck)
    if (!crane || J.claimed.has(crane) || !this.reach(crane, t.x, t.z) || !this.reach(crane, pr.x, pr.z)) { this.markProp(p, pr); return; }
    if (pr.st === 'new') {
      if (!isFree(crane)) { if (p.t - p.gainT > WAIT_MAX) { this.markProp(p, pr); } return; }
      // lift it, then set it down where the plan says
      const o = new THREE.Vector3(t.x, t.y, t.z); o.order = true; o.pick = t; o.build = p;
      const d = new THREE.Vector3(pr.x, sand.heightAt(pr.x, pr.z), pr.z); d.order = true; d.build = p;
      crane.orders.push(o, d); kick(crane);
      J.owner.set(crane, p); pr.st = 'lift'; pr.crane = crane; pr.tt = 0;
      return;
    }
    pr.tt += 0.25;
    const idle = !crane.task && !crane.orders.some((o) => o.build === p);
    if ((idle && t.st === 'out' && pr.tt > 1) || pr.tt > 80) this.markProp(p, pr);
  }
  markProp(p, pr) {
    const J = this.J;
    pr.st = 'placed'; p.gainT = p.t;
    if (pr.crane) J.owner.delete(pr.crane);
    for (const c of this.disc(pr.x, pr.z, 0.75)) { const q = p.pos[c]; if (q) p.done[q - 1] = 1; }
    J.refresh = true;
  }
  reach(cr, x, z) { const d = Math.hypot(x - cr.root.position.x, z - cr.root.position.z); return d > 3.2 && d < 24.5; }
  besideCrane(cr, pr) {
    if (!cr) return [pr.x, pr.z];
    const c = cr.root.position; let ux = pr.x - c.x, uz = pr.z - c.z; const d = Math.hypot(ux, uz) || 1;
    return [c.x + ux / d * 5.5 + (Math.random() - 0.5), c.z + uz / d * 5.5 + (Math.random() - 0.5)];
  }
  runTrees(p, dt) {
    p.tt -= dt;
    if (p.tt > 0) return;
    const tr = p.trees[p.next++];
    if (!tr) { this.finishPart(p); return; }
    this.host.plant(tr.k, tr.x, tr.z, tr.s);
    for (const c of this.disc(tr.x, tr.z, 0.9)) { const q = p.pos[c]; if (q) p.done[q - 1] = 1; }
    this.J.refresh = true;
    p.tt = 0.6;
  }

  // ------------------------------------------------------------------ the sand
  // the kinds of ground (and wetness) of some zones, laid a few hundred cells a frame
  queueGround(zones) {
    const J = this.J, zs = zones.map((k) => Z[k]);
    for (let c = 0; c < J.P.N; c++) if (zs.includes(J.P.z[c]) && !J.painted[c]) J.wave.push(c);
  }
  layCell(c, how) {
    const J = this.J, P = J.P, s = this.host.sand, k = P.idx[c];
    J.painted[c] = 1;
    const g = how === 'under' ? P.u[c] : P.g[c];
    if (g >= 0) s.setGround(k, g, P.u[c], how === 'under' ? 0 : P.t[c]);
    if (P.m[c] >= 0) s.m[k] = Math.max(s.m[k], P.m[c] * 0.9);
    const n = s.n, i = k % n, j = (k / n) | 0, D = J.dirty || (J.dirty = [i, j, i, j]);
    if (i < D[0]) D[0] = i; if (j < D[1]) D[1] = j; if (i > D[2]) D[2] = i; if (j > D[3]) D[3] = j;
  }
  flushDirty() {
    const D = this.J.dirty;
    if (!D) return;
    this.host.sand.markDirtyCells(D[0], D[1], D[2], D[3]);
    this.J.dirty = null;
  }
  // where a pass machine's tool is down, the scene's ground is laid and the ghost's cells there are done
  paintUnder(p) {
    const J = this.J, reg = J.sceneReg, n = reg.n, how = p.def.paint, R = PAINT_R[p.kind] || 1.2;
    const zs = (p.def.zones || []).map((k) => Z[k]);
    for (const m of p.machines) {
      if (!this.mine(m.target, p)) continue;
      const st = m.steps && m.steps[0];
      if (!st || !(st.work || st.k === 'anim')) continue;
      const q = m.root.position, i0 = Math.floor((q.x - R + reg.half) / CELL), i1 = Math.floor((q.x + R + reg.half) / CELL);
      const j0 = Math.floor((q.z - R + reg.half) / CELL), j1 = Math.floor((q.z + R + reg.half) / CELL);
      for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) {
        const c = j * n + i, pq = p.pos[c];
        if (!pq || p.done[pq - 1]) continue;
        if (Math.hypot(reg.cx(c) - q.x, reg.cz(c) - q.z) > R) continue;
        p.done[pq - 1] = 1; p.nDone++; J.refresh = true;
        if (!how) continue;
        for (let s = J.start[c]; s < J.start[c + 1]; s++) { const pc = J.ord[s]; if (zs.includes(J.P.z[pc])) this.layCell(pc, how); }
      }
    }
  }
  // the water truck's spray, helped along so a lake fills in a minute or two rather than ten
  boostWater(p, dt) {
    const sand = this.host.sand;
    if (p.added >= p.need * 1.6) return;
    for (const m of p.machines) {
      if (!this.mine(m.target, p)) continue;
      const st = m.steps && m.steps[0];
      // (a truck that has been held up near the lake for a while sprays from where it is)
      const late = p.t > 30 && p.added < p.need * 0.5;
      if (typeof m.local !== 'function' || (!late && (!st || !(st.work || st.k === 'anim')))) continue;
      // its spray reaches the nearest bit of the lake (the water then runs down into the bottom)
      const P = m.local(0, -2.75), W = p.wreg;
      if (!W.contains(P.x, P.z, late ? 7 : 5)) continue;
      let best = -1, bd = Infinity;
      for (const c of W.list) { const d = (W.cx(c) - P.x) ** 2 + (W.cz(c) - P.z) ** 2; if (d < bd) { bd = d; best = c; } }
      if (best < 0) continue;
      const rate = clamp(p.need / 25, 15, 90) * dt;
      sand.addWater(W.cx(best), W.cz(best), 0.6, rate);
      p.added += rate;
    }
  }
  // a slice of the measured parts' cells each tick: done when the sand (or water) is where the plan wants it
  measure() {
    const J = this.J, P = J.P;
    for (const p of J.parts) {
      if (!MEASURE[p.kind] || p.state === 'done' || p.state === 'skip' || !p.cells.length) continue;
      if (p.kind !== 'spoil' && p.state !== 'run') continue;
      const n = p.cells.length, cnt = Math.min(n, 160);
      p.mi = p.mi || 0;
      for (let k = 0; k < cnt; k++) {
        const q = p.mi++ % n, c = p.cells[q];
        let ok;
        if (p.kind === 'dig') ok = P.curAt(c) <= P.T[c] + TOL;
        else if (p.kind === 'water') ok = P.surfAt(c) >= P.WT[c] - 0.06;
        else ok = P.curAt(c) >= P.T[c] - TOL;
        if (ok && !p.done[q]) { p.done[q] = 1; p.nDone++; J.refresh = true; }
        else if (!ok && p.done[q] && p.kind !== 'dig') { p.done[q] = 0; p.nDone--; J.refresh = true; }
      }
    }
  }

  // ------------------------------------------------------------------ every frame
  update(dt) {
    const J = this.J;
    if (!J) return false;
    dt = Math.min(dt, 0.1);
    J.t += dt;
    const H = this.host, sand = H.sand;
    if (!J.ending) {
      for (const p of J.parts) if (p.state === 'run') {
        if (PASSES[p.kind]) this.paintUnder(p);
        if (p.kind === 'water') this.boostWater(p, dt);
      }
      J.tick -= dt;
      if (J.tick <= 0) {
        J.tick = 0.25;
        this.measure();
        for (const p of J.parts) this.runPart(p, 0.25);
        if (J.t > ALL_MAX) for (const p of J.parts) this.finishPart(p, p.state === 'run' ? 'done' : 'skip');
        if (J.parts.every((p) => p.state === 'done' || p.state === 'skip')) this.finish();
      }
    }
    // the ground of finished parts, a few hundred cells a frame
    if (J.wave.length) { const q = J.wave.splice(0, 500); for (const c of q) if (!J.painted[c]) this.layCell(c, 'top'); }
    this.flushDirty();
    if (J.refresh) { J.refresh = false; J.ghost.refresh(); }
    J.ghost.update(dt, sand);
    this.placeX();
    if (J.ending && J.ghost.gone && !J.wave.length) { this.drop(); return true; }
    return true;
  }

  // the whole scene is done (or ran out of time): a soft chime, the ghost fades, the machines are free again
  finish() {
    const J = this.J;
    if (!J || J.ending) return;
    J.ending = true;
    for (const [m] of J.owner) this.strip(m, false);
    J.owner.clear();
    for (const p of J.parts) if (p.def.kinds && p.state !== 'skip') this.queueGround(p.def.kinds);
    J.ghost.fadeOut();
    this.showX(false);
    this.chime();
    if (this.host.onChange) this.host.onChange(null);
  }
  // stop building: every machine at work on it stops (tidily) and waits where it is; what is built stays
  cancel() {
    const J = this.J;
    if (!J) return;
    for (const [m] of J.owner) this.strip(m, true);
    J.owner.clear();
    for (const p of J.parts) if (p.state !== 'done') p.state = 'skip';
    J.ending = true;
    J.ghost.fadeOut();
    this.showX(false);
    if (this.host.onChange) this.host.onChange(null);
  }
  // gone at once (the sandbox was reset)
  drop() {
    const J = this.J;
    if (!J) return;
    if (!J.ending) this.cancel();
    if (J.wave.length) { for (const c of J.wave) if (!J.painted[c]) this.layCell(c, 'top'); J.wave.length = 0; this.flushDirty(); }
    this.host.group.remove(J.ghost.mesh);
    J.ghost.dispose();
    this.J = null;
    this.showX(false);
  }

  chime() {
    const a = this.host.audio;
    if (!a || !a.ready || !a.ctx || !a.master) return;
    try {
      const c = a.ctx, t0 = c.currentTime + 0.05;
      [659.25, 783.99, 1046.5].forEach((f, q) => {
        const o = c.createOscillator(), g = c.createGain(), t = t0 + q * 0.16;
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 1.1);
        o.connect(g).connect(a.master);
        o.start(t); o.stop(t + 1.2);
      });
    } catch (e) { /* no sound */ }
  }

  // ------------------------------------------------------------------ the little "x" that stops the build
  showX(on) {
    if (typeof document === 'undefined' || !this.host.camera || !this.host.canvas) return;
    if (!this.xBtn) {
      const st = document.createElement('style');
      st.textContent = `.build-x { position: fixed; left: 0; top: 0; width: 46px; height: 46px; margin: -23px 0 0 -23px; padding: 0;
  border: 3px solid rgba(255,138,61,.9); border-radius: 50%; background: rgba(255,255,255,.88); cursor: pointer; z-index: 11;
  touch-action: none; -webkit-tap-highlight-color: transparent; box-shadow: 0 2px 6px rgba(0,0,0,.25); }
.build-x[hidden] { display: none; }
.build-x svg { width: 100%; height: 100%; display: block; }
.build-x:active { transform-origin: center; filter: brightness(.9); }`;
      document.head.appendChild(st);
      const b = this.xBtn = document.createElement('button');
      b.className = 'build-x'; b.type = 'button'; b.hidden = true;
      b.setAttribute('aria-label', 'Stop building');
      b.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M13 13 L27 27 M27 13 L13 27" stroke="#6b6b6b" stroke-width="4.5" stroke-linecap="round"/></svg>';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.cancel(); });
      for (const t of ['pointerup', 'click', 'contextmenu']) b.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
      document.body.appendChild(b);
      this.xs = [-1, -1];
    }
    this.xBtn.hidden = !on;
  }
  placeX() {
    const b = this.xBtn, J = this.J;
    if (!b || b.hidden || !J) return;
    const P = J.P, [x, z] = P.toWorld(P.ra * 0.82, -P.rb * 0.82);
    const v = this._v.set(x, this.host.sand.inside(x, z) ? this.host.sand.surfaceAt(x, z) + 0.4 : 0.4, z).project(this.host.camera);
    const r = this.host.canvas.getBoundingClientRect();
    const sx = Math.max(r.left + 34, Math.min(r.right - 34, r.left + (v.x + 1) / 2 * r.width));
    const sy = Math.max(r.top + 34, Math.min(r.bottom - 130, r.top + (1 - v.y) / 2 * r.height));
    if (Math.abs(sx - this.xs[0]) > 0.5 || Math.abs(sy - this.xs[1]) > 0.5) {
      this.xs = [sx, sy];
      b.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  }
}
