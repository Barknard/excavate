// The foreman: the site boss who makes the machines work as one crew. Real crews run on a few simple rules (see
// crew-research.md): jobs go in order (fell trees, break rock, dig and haul, then spread, wet and roll), each machine
// goes where the ground suits it (tracks on mud, snow, wet or steep ground; wheeled trucks on firm, gentle ground), the
// digger and its trucks run a load-and-haul loop, nobody drives into a swinging excavator's reach, and every move is
// called on the radio first. This file is that boss. It never drives a machine itself: it only decides who goes
// where and when, through the same orders and team jobs a child's taps give (team.js, vehicles.js).
//
// What it runs:
//   haul crews  An excavator (or backhoe) working a painted area has a crew of dump trucks. The trucks wait in a line
//               at a queue spot just outside the swing, on firm flat ground toward where the loads go. One truck at a
//               time is called in ("back in", then "your turn" for the next); the digger holds its scoop until a truck
//               is beside it instead of spilling the sand (excavator.js asks holdDigger). A loaded truck leaves for the
//               dump spots (low, firm ground a little way off, or the quick build's pile cells). How many trucks: the
//               "match factor" a real site uses, the haul time against the loading time, and one more joins whenever
//               the digger keeps waiting with nobody in line (only free trucks, never one a child is using).
//   swing zone  While an excavator digs, a circle as wide as its reach plus its tail swing is closed to everyone but the
//               truck being loaded: a machine about to drive in stops at the edge ("wait"), the digger finishes its
//               scoop and holds, the machine goes by, and the digger answers "all clear" (vehicles.js asks swingGate).
//   phases      Before digging: rocks in the painted area are broken first (a free rock breaker; the digger holds on a
//               spot with a rock until it is broken), and standing trees are felled by a feller buncher if the fleet has
//               one (kind 'feller', src/feller.js, through its workArea: a clearly marked hook, skipped when there is no
//               feller). After digging or filling: the spoil or fill is spread (bulldozer), wetted (water truck) and
//               rolled (roller), one after the other, each waiting for the one before. Quick builds (buildjob.js) tell
//               the foreman when each part starts and ends, so it picks machines that suit the ground and calls the
//               hand-over on the radio ("your turn").
//   ground      groundCost(x, z) for route planning (nav.js): wheeled machines keep to firm, gentle ground.
//
// A child's own order always wins: a tap is never held for a truck, a machine the child sends somewhere leaves the
// crew (its team job ends, team.js), and the foreman only ever recruits free machines (team.js isFree).
// Cost: the thinking runs four times a second and touches a handful of machines; swingGate is a few multiplies per
// moving machine per frame and nothing at all when no excavator is digging. Well under 0.3 ms a frame.
//
// API: new Foreman({ sand, fleet })   fleet.foreman = foreman   update(dt)   stats (for tests)
//   holdDigger(dig) -> true: hold the next scoop          holdTruck(truck) -> true: the truck waits in line (readyTick)
//   swingGate(m, d, dh) -> 0 stop at the swing zone's edge, 1 go on (moveBy)   groundCost(m) -> (x, z) => extra cost
//   phaseStart(job, part, machines), phaseEnd(job, part, state) (buildjob.js)   order(kinds, near), cost(m, x, z)
//   roleOf(truck) -> 'queue' | 'load' | 'haul' | null (tests)
import { Region } from './region.js';
import { isFree, greet, areasOf, YIELD } from './team.js';
import { dropFor, sandSpots, showAuto, hideAuto, pileAxes } from './teamup.js';   // the team's unload flag, planted by the child (jobring.js Drop spot)

const TICK = 0.25;                 // seconds between the foreman's looks at the site
const SWING_R = 5.7;               // excavator reach (4.6) plus tail swing and a little room
const QUEUE_D = SWING_R + 3.4;     // trucks wait this far from the digger
const SLOT_GAP = 4.6;              // between trucks waiting in line
const NEAR = 46;                   // machines further than this are not asked to join
const HOLD_COMING = 40;            // seconds the digger holds for a truck on its way
const HOLD_NONE = 14;              // ... when every truck is away hauling (then it tips beside itself)
const PATIENCE = 20;               // after a wait that came to nothing, seconds the digger digs on without waiting again
const WAIT_MAX = 8;                // seconds a machine waits at the swing zone's edge before it goes on anyway
const LOAD_T = 22;                 // seconds to load a dump truck (three excavator scoops)
const TRUCK_V = 1.8;               // a dump truck's usual speed on site, units per second
const MAX_TRUCKS = 3;
const SNOW = 4, MUD = 5;           // sim.js ground kinds
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const asleep = (m) => m.state === 'asleep' || m.state === 'sleeping';
const tracked = (m) => m.kind === 'excavator' || !!(m.spec && (m.spec.steer === 'track'));

// a painted region kept quiet: machines work it, but no orange paint is shown for it (the foreman's own areas)
function quiet(reg) {
  for (const c of reg.list) { reg.want[c] = 0; reg.cur[c] = 0; }
  reg.easing = false; reg.fadeV++;
  return reg;
}
function copyRegion(a) { return a.minus(new Region(a.size, a.ox, a.oz)); }

export class Foreman {
  constructor({ sand, fleet }) {
    this.sand = sand; this.fleet = fleet;
    this.t = 0; this.acc = 0; this.now = 0;
    this.crews = new Map();          // digger -> crew
    this.zones = [];                 // live swing zones { owner, x, z, r }
    this.lastZone = new Map();       // digger -> its zone, kept after it stops swinging (who is passing through)
    this.chains = [];                // follow-up phases: spread, wet, roll
    this.fills = new Map();          // dump truck -> the painted area it is filling
    this.builds = new Map();         // quick build job -> { last: machines of the part that ended last }
    this._g = {};
    this.stats = { crews: 0, backins: 0, turns: 0, joins: 0, holds: 0, swingWaits: 0, clears: 0, breaks: 0, fells: 0, phases: [], ms: 0, ticks: 0 };
  }

  // ------------------------------------------------------------------ the ground
  // how the ground at (x, z) is for driving: { kind, firm, slope }
  ground(x, z) {
    const s = this.sand, g = this._g;
    if (!s.inside(x, z, 0.8)) { g.kind = 0; g.firm = 0.6; g.slope = 0; return g; }
    s.groundFeel(x, z, g);
    g.kind = s.materialAt(x, z);
    const e = 0.7;
    const sx = (s.heightAt(x + e, z) - s.heightAt(x - e, z)) / (2 * e), sz = (s.heightAt(x, z + e) - s.heightAt(x, z - e)) / (2 * e);
    g.slope = Math.hypot(sx, sz);
    return g;
  }
  // how well machine m goes on the ground at (x, z): 1 fine, down toward 0 for wheels on mud, snow, soft or steep
  goes(m, x, z) {
    const g = this.ground(x, z);
    if (tracked(m)) return g.slope > 0.9 ? 0.5 : 1;   // tracks float on soft ground and grip in mud and snow
    let s = 1;
    if (g.kind === MUD) s *= 0.35;
    else if (g.kind === SNOW) s *= m.kind === 'snowplow' ? 1 : 0.55;
    if (g.firm < 0.42) s *= 0.4 + g.firm;
    if (g.slope > 0.32) s *= clamp(1 - (g.slope - 0.32) * 2.2, 0.25, 1);
    return s;
  }
  // a cost multiplier for sending m to work at (x, z) (1 = suits it)
  cost(m, x, z) { return 1 / Math.max(0.25, this.goes(m, x, z)); }
  // machine kinds in the order to try them for work at `near`: on poor ground, tracked kinds first
  order(kinds, near) {
    if (!near || kinds.length < 2) return kinds;
    const g = this.ground(near.x, near.z);
    const poor = g.kind === MUD || g.kind === SNOW || g.firm < 0.42 || g.slope > 0.32;
    if (!poor) return kinds;
    const has = (k) => this.fleet.find((m) => m.kind === k);
    return kinds.slice().sort((a, b) => { const A = has(a), B = has(b); return (A && tracked(A) ? 0 : 1) - (B && tracked(B) ? 0 : 1); });
  }
  // route planning (nav.js): extra cost per unit driven at (x, z) for a wheeled machine (mud, snow, soft, steep)
  groundCost(m) {
    if (tracked(m)) return null;
    // one look per metre square: a route search asks about the same ground many times
    const memo = new Map();
    return (x, z) => {
      const key = Math.floor(x) * 4096 + Math.floor(z);
      let c = memo.get(key);
      if (c === undefined) { const g = this.goes(m, Math.floor(x) + 0.5, Math.floor(z) + 0.5); c = g >= 0.95 ? 0 : (1 - g) * 2.2; memo.set(key, c); }
      return c;
    };
  }

  // ------------------------------------------------------------------ once a frame
  update(dt) {
    this.acc += dt;
    if (this.acc < TICK) return false;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.acc = 0; this.now += TICK;
    this.zonesTick();
    for (const m of this.fleet) if ((m.kind === 'excavator' || m.kind === 'backhoe') && m.root) this.crewTick(m);
    for (const [d, C] of this.crews) if (!this.fleet.includes(d)) this.crews.delete(d);
    this.fillTick();
    for (let i = this.chains.length - 1; i >= 0; i--) if (this.chainTick(this.chains[i])) this.chains.splice(i, 1);
    this.stats.ticks++;
    if (t0) this.stats.ms += performance.now() - t0;
    return false;   // the foreman never keeps the picture drawing by itself
  }

  say(kind, a, b) { const R = this.fleet.radio; if (R && a && b && a !== b) R.event(kind, a, b); }

  // ------------------------------------------------------------------ haul crews
  working(d) {
    if (!d.area || d.parked || d.parkWanted || asleep(d)) return false;
    if (d.target && d.target.area) return true;
    return d.orders.some((o) => o.area);
  }
  crewTick(d) {
    let C = this.crews.get(d);
    const busy = this.working(d);
    if (!C) {
      if (!busy) return;
      C = { dig: d, trucks: [], actives: [], called: false, side: null, zone: null, build: false, slots: [], qAt: null, qT: 0,
        holdT: 0, waitAcc: 0, want: 1, recruitT: 2, loads: 0, breaker: null, rocks: [], feller: null, t: 0 };
      this.crews.set(d, C);
      this.stats.crews++;
      this.beforeDig(C);
    }
    C.t += TICK;
    C.trucks = this.fleet.filter((m) => m.kind === 'dumptruck' && m.job && m.job.kind === 'away' && m.job.mate === d);
    for (const t of C.trucks) {
      // a load landing (the bed tipped): one more for the spread afterwards
      if (t.tilt > 0.3 && !t._fmTip) { t._fmTip = true; C.loads++; }
      else if (t.tilt < 0.05) t._fmTip = false;
    }
    if (!busy) {
      // the digging is over: the trucks take their last loads away by themselves (team.js); then the spoil is spread
      if (C.trucks.some((t) => t.load > 5 || (t.hauling && t.hauling()))) return;
      this.crews.delete(d);
      hideAuto(d);
      if (!C.build && C.zone && C.loads >= 2) this.chain(this.spotsRegion(C.zone), ['spread', 'roll'], d, 'spoil');
      return;
    }
    // where the loads go: the quick build's pile cells as they are; otherwise low, firm ground a truck can reach
    const lead = C.trucks[0];
    const fk = ((d.dropAt && d.dropAt.v) || 0) + ':' + ((lead && lead.dropAt && lead.dropAt.v) || 0);
    if (C.flagKey !== undefined && C.flagKey !== fk && !C.build) C.zone = null;   // a flag planted, moved or taken away
    C.flagKey = fk;
    if (lead && !C.zone) {
      C.build = !!lead.job.build;
      const z = C.build ? null : this.dumpSpots(d, lead);
      if (z) { lead.dumpZone = z; lead.dumpNext = 0; }
      C.zone = lead.dumpZone;
      C.want = this.matchTrucks(d, C.zone);
    }
    if (C.build && lead && lead.dumpZone && lead.dumpZone !== C.zone) C.zone = lead.dumpZone;   // the build moved its pile
    for (const t of C.trucks) if (C.zone && t !== lead && !t.job.build && t.dumpZone !== C.zone && !(t.hauling && t.hauling())) t.dumpZone = C.zone;
    // the line: re-placed when the digger has moved on
    const p = d.root.position, T = d.target || p;
    if (!C.qAt || Math.hypot(T.x - C.qAt.x, T.z - C.qAt.z) > 3.5 || (C.qT -= TICK) <= 0) this.placeQueue(C);
    // who is called in. Double-side loading, as on a real site: a truck each side of the digger, so the bucket always
    // has a bed to tip into while the other truck pulls out and the next one comes in. Only one truck moves in at a
    // time: the next is called once the one before is in place. A truck stays called in until it is full and leaves.
    C.actives = C.actives.filter((t) => C.trucks.includes(t) && !t.parked && this.role(C, t) !== 'haul');
    const arriving = C.actives.some((t) => t.state !== 'ready' || !this.inReach(d, t));
    C.arriveT = arriving ? (C.arriveT || 0) + TICK : 0;
    // (a truck still shuffling into place after a few seconds: the next one may come in on the other side meanwhile)
    if (C.actives.length < 2 && (!arriving || C.arriveT > 5)) {
      let best = null, bd = Infinity;
      for (const t of C.trucks) {
        if (this.role(C, t) !== 'queue' || t.parked || asleep(t) || t.load >= t.fillAt() * 0.95) continue;
        const q = t.root.position, dd = Math.hypot(q.x - p.x, q.z - p.z);
        if (dd < bd) { bd = dd; best = t; }
      }
      if (best) {
        // its side: the side of the digger it is on now (no driving round), or the other one if a truck is loading there
        const other = C.actives[0], S = C.side || { x: 1, z: 0 }, q = best.root.position;
        const k = (q.x - p.x) * S.x + (q.z - p.z) * S.z < 0 ? -1 : 1;
        let side = { x: S.x * k, z: S.z * k };
        if (other && other.job.side && other.job.side.x * side.x + other.job.side.z * side.z > 0) side = { x: -side.x, z: -side.z };
        best.job.side = side;
        C.actives.push(best);
        // a truck on its way to the line: let it come straight in (its drive to the line is dropped)
        if (best.steps && best.steps[0] && best.steps[0].queue) { best.steps.length = 0; best.drive = null; best.v = 0; best.state = 'ready'; best.helpT = 0; }
        best._fmCalled = false;
      }
    }
    // the call: once the truck is near enough to hear it (a far truck is still driving over from where it was)
    for (const A of C.actives) {
      if (A._fmCalled || Math.hypot(A.root.position.x - p.x, A.root.position.z - p.z) > 16) continue;
      A._fmCalled = true;
      if (C.called) { this.say('turn', d, A); this.stats.turns++; } else { this.say('backin', d, A); this.stats.backins++; }
      C.called = true;
    }
    // a called truck that cannot get in (a tree, a bank or the digger itself in the way): after a while it tries the
    // other side, then wherever the truck itself thinks best, instead of nudging at the same spot for ever
    for (const A of C.actives) {
      const q = A.root.position, w = A._fmStuck || (A._fmStuck = { x: q.x, z: q.z, t: 0, tries: 0 });
      if (this.inReach(d, A)) { w.tries = 0; w.t = 0; continue; }
      if (Math.hypot(q.x - w.x, q.z - w.z) > 0.5) { w.x = q.x; w.z = q.z; w.t = 0; continue; }
      if ((w.t += TICK) < 8) continue;
      w.t = 0; w.tries++;
      if (w.tries === 1 && A.job.side) A.job.side = { x: -A.job.side.x, z: -A.job.side.z };
      else A.job.side = null;
      if (w.tries >= 2) C.noHoldUntil = Math.max(C.noHoldUntil || 0, this.now + 30);   // no waiting on a truck that is stuck
      if (A.steps && A.steps.length && A.state === 'driving') { A.steps.length = 0; A.drive = null; A.v = 0; A.state = 'ready'; A.helpT = 0; }
    }
    // the digger keeps waiting with nobody in line: one more truck (a real site's "under-trucked" loader)
    if (d.state === 'holding' && d.waitTruck) { C.holdT += TICK; C.waitAcc += TICK; } else C.holdT = 0;
    const queued = C.trucks.some((t) => this.role(C, t) === 'queue');
    if ((C.recruitT -= TICK) <= 0 && C.trucks.length < MAX_TRUCKS && (C.trucks.length < C.want || (C.waitAcc > 6 && !queued))) {
      C.recruitT = 4;
      const t = this.pick(['dumptruck'], p.x, p.z, (m) => m.load < m.capacity * 0.1 && !!m.haulAway);
      if (t) { this.join(t, C); C.waitAcc = 0; }
    }
    this.breakTick(C);
  }
  // the trucks a real site would put on this digger: how long a truck's round trip takes against its loading time
  matchTrucks(d, zone) {
    if (!zone || !zone.length) return 1;
    let x = 0, z = 0;
    for (const s of zone) { x += s.x; z += s.z; }
    x /= zone.length; z /= zone.length;
    const p = d.root.position, dist = Math.hypot(x - p.x, z - p.z);
    const load = LOAD_T * 46 / (YIELD[d.kind] || 46);   // a smaller bucket takes longer to fill a bed
    const cycle = load + 2 * dist / TRUCK_V + 14;   // load, there and back, tip and turn
    return clamp(Math.ceil(cycle / load), 1, MAX_TRUCKS);
  }
  role(C, t) {
    if (t.tilt > 0.02 || (t.hauling && t.hauling()) || t.load >= t.fillAt()) return 'haul';
    return C.actives.includes(t) ? 'load' : 'queue';
  }
  crewOf(t) {
    const j = t.job;
    if (!j || j.kind !== 'away' || !j.mate) return null;
    return this.crews.get(j.mate) || null;
  }
  roleOf(t) { const C = this.crewOf(t); return C ? this.role(C, t) : null; }
  // a free truck joins a digger's crew (its team job, as team.js's haulAway gives it, without taking the digger's mate)
  join(t, C) {
    if (t.job || t.parked) return false;
    t.job = { kind: 'away', mate: C.dig, left: Infinity, src: null, crew: true };
    t.dumpZone = C.zone || []; t.dumpNext = C.trucks.length;
    t.atHelper = null; t.helpTries = 0;
    C.trucks.push(t);
    greet(this.fleet, C.dig, t);
    this.stats.joins++;
    return true;
  }
  // the nearest free machine of one of these kinds, close enough and on ground it can work
  pick(kinds, x, z, ok = null) {
    let best = null, bd = Infinity;
    for (const m of this.fleet) {
      if (!kinds.includes(m.kind) || !isFree(m) || (ok && !ok(m))) continue;
      const q = m.root.position;
      if (!this.sand.inside(q.x, q.z, 1)) continue;   // the preserve: only machines in the sim window
      const d = Math.hypot(q.x - x, q.z - z);
      if (d > NEAR) continue;
      const c = d * this.cost(m, x, z);
      if (c < bd) { bd = c; best = m; }
    }
    return best;
  }

  // the line of waiting trucks: straight out to the side the trucks load on (the side toward the dump spots, as
  // vehicles.js helperSpot picks it for a truck coming from there), just outside the swing, so the next truck only has
  // to drive a few metres in when it is called; on the firmest, flattest ground near there, clear of painted areas
  placeQueue(C) {
    const d = C.dig, p = d.root.position, s = this.sand;
    const T = d.target || p;
    C.qAt = { x: T.x, z: T.z }; C.qT = 8;
    let dx = T.x - p.x, dz = T.z - p.z, dl = Math.hypot(dx, dz);
    if (dl < 0.5) { dx = Math.sin(d.heading || 0); dz = Math.cos(d.heading || 0); dl = 1; }
    dx /= dl; dz /= dl;
    // where it stands to dig (still on its way: where it will stand), and the loading side
    const E = dl > 5.2 ? { x: T.x - dx * 3.2, z: T.z - dz * 3.2 } : { x: p.x, z: p.z };
    let sx = dz, sz = -dx;
    if (C.zone && C.zone.length) {
      let zx = 0, zz = 0;
      for (const q of C.zone) { zx += q.x; zz += q.z; }
      if ((zx / C.zone.length - E.x) * sx + (zz / C.zone.length - E.z) * sz < 0) { sx = -sx; sz = -sz; }
    }
    C.side = { x: sx, z: sz };
    const avoid = areasOf(this.fleet), lim = (s.bound ?? s.size / 2) - 3, truck = C.trucks[0];
    C.slots = [];
    for (let k = 0; k < MAX_TRUCKS - 1; k++) {
      let best = null, bs = -Infinity;
      for (const side of [1, -1]) for (const a of [0, -1.5, 1.5, -3, 3]) for (const r of [0, 1.5, 3]) {
        const R = QUEUE_D + r + k * SLOT_GAP;
        const x = E.x + sx * side * R + dx * a, z = E.z + sz * side * R + dz * a;
        if (Math.abs(x) > lim || Math.abs(z) > lim || !s.inside(x, z, 2)) continue;
        if (Math.hypot(x - E.x, z - E.z) < SWING_R + 2.2) continue;
        let sc = -Math.abs(a) * 0.5 - r * 0.6 - (side < 0 ? 2.5 : 0);
        if (truck) sc += 4 * this.goes(truck, x, z);
        for (const ar of avoid) if (ar.contains(x, z, 1.5)) { sc -= 8; break; }
        for (const q of C.slots) if (Math.hypot(q.x - x, q.z - z) < SLOT_GAP - 0.5) sc -= 10;
        for (const o of this.fleet) {
          if (o === d || C.trucks.includes(o) || !o.root) continue;
          if (Math.hypot(o.root.position.x - x, o.root.position.z - z) < (o.radius || 2) + 2.2) { sc -= 6; break; }
        }
        if (sc > bs) { bs = sc; best = { x, z }; }
      }
      if (best) C.slots.push(best);
    }
  }
  // readyTick asks (vehicles.js): a crew truck that is not the one called in waits in its place in the line.
  // An idle truck that would drive over to a working excavator by itself joins that digger's crew instead.
  holdTruck(t) {
    let C = this.crewOf(t);
    if (!C && !t.job && t.load < t.capacity * 0.1 && !t.parked) {
      for (const [d, K] of this.crews) {
        if (K.trucks.length >= MAX_TRUCKS || !this.working(d)) continue;
        const q = t.root.position, p = d.root.position;
        if (Math.hypot(q.x - p.x, q.z - p.z) < 28 && this.join(t, K)) { C = K; break; }
      }
    }
    if (!C) return false;
    const r = this.role(C, t);
    if (r === 'load') {
      // already beside the digger with its bed in reach: it stays put (the bucket swings to it; a truck shuffling round
      // to a new spot each time the digger turns to a new bite only wastes time), unless it stands on the next bite
      const T = C.dig.target, q = t.root.position;
      if (t.load < t.fillAt() && t.canReceive() && this.inReach(C.dig, t) && !(T && Math.hypot(T.x - q.x, T.z - q.z) < 2.6)) { t.atHelper = C.dig; t.idle = 0; return true; }
      return false;
    }
    if (r !== 'queue' || !C.slots.length) return false;
    t.idle = 0; t.atHelper = null;
    let k = 0;
    for (const o of C.trucks) if (o !== t && this.role(C, o) === 'queue' && C.trucks.indexOf(o) < C.trucks.indexOf(t)) k++;
    const S = C.slots[Math.min(k, C.slots.length - 1)], q = t.root.position;
    if (Math.hypot(S.x - q.x, S.z - q.z) > 1.8) {
      t.state = 'driving';
      t.steps = [{ k: 'drive', x: S.x, z: S.z, tol: 0.9, queue: true }];
    }
    return true;
  }
  // excavator.js asks before each scoop of a painted area: hold it? (never for a child's tap)
  holdDigger(d) {
    const T = d.target;
    if (!T || !T.area || d.orders.some((o) => !o.area)) return false;   // a child's tap waiting: no holding up
    if (this.passing(d)) return true;   // someone is going by inside the swing: let them through first
    const C = this.crews.get(d);
    if (!C) return false;
    // a rock on this spot and the breaker still at it: wait for the rock to be broken
    if (C.breaker && C.rocks.some((r) => r.st === 'out' && Math.hypot(r.x - T.x, r.z - T.z) < 2.6) && this.busy(C.breaker)) return true;
    // the feller still cutting near this spot: wait for it to finish
    // (or still on its way: a standing tree by this spot is the feller's, not the bucket's)
    if (C.feller && this.busy(C.feller) && (Math.hypot(C.feller.root.position.x - T.x, C.feller.root.position.z - T.z) < 6
        || (typeof C.feller.treesAround === 'function' && C.feller.treesAround(T.x, T.z, 2.6).length))) return true;
    if (!C.trucks.length) return false;
    // it waited its fill not long ago and no truck came: keep digging (spilling beside) for a while, no idling
    if (this.now < (C.noHoldUntil || 0)) return false;
    // a truck is beside the digger, bed in reach: dig
    for (const t of C.trucks) if (t.canReceive() && this.inReach(d, t)) { C.pat = 0; return false; }
    if (d.state !== 'holding' || !d.waitTruck) { C.holdStart = this.now; this.stats.holds++; }
    const held = this.now - (C.holdStart ?? this.now);
    const coming = C.trucks.some((t) => this.role(C, t) !== 'haul' && !t.parked);
    if (held < (coming ? HOLD_COMING : HOLD_NONE)) return true;
    // and each wait in a row that comes to nothing makes the next pause longer (a truck that cannot get in)
    C.pat = Math.min(120, C.pat ? C.pat * 2 : PATIENCE);
    C.noHoldUntil = this.now + C.pat;
    return false;
  }
  // the trucks for the digger's next scoop, in the order to try them: its crew's trucks being loaded, the fullest
  // first (fill one truck and send it off, as a real operator does), then any other machine
  trucksFor(d) {
    const C = this.crews.get(d);
    if (!C || C.actives.length < 2) return this.fleet;
    const out = C.actives.slice().sort((a, b) => b.load - a.load);
    for (const m of this.fleet) if (!out.includes(m)) out.push(m);
    return out;
  }
  inReach(d, t) {
    const b = t.bedWorld();
    if (typeof d.toLowerPolar === 'function') { const r = d.toLowerPolar(b).r; return r > 2.2 && r < 4.5; }
    return t.bedNear ? t.bedNear(d) : false;
  }
  busy(m) { return !!m && !m.parked && (!!m.target || (m.orders && m.orders.length > 0) || (m.steps && m.steps.length > 0)); }

  // where a digger's trucks tip: low ground a little way off the painted area, firm and flat enough for a truck,
  // three spots side by side so the loads spread instead of towering (like team.js haulAwaySpots, ground-aware)
  dumpSpots(d, truck) {
    const F = dropFor(d, truck);
    if (F) return sandSpots(F, this.sand);   // the child's flag: the loads go there
    const A = d.area;
    if (!A) return null;
    const I = A.info(), s = this.sand, avoid = areasOf(this.fleet);
    const rad = Math.max(I.amax - I.amin, I.bmax - I.bmin) / 2;
    const lim = (s.bound ?? s.size / 2) - 3;
    let best = null, bs = -Infinity;
    for (let r = rad + 5; r <= rad + 11; r += 1.5) for (let a = 0; a < 24; a++) {
      const x = I.cx + Math.cos(a / 24 * Math.PI * 2) * r, z = I.cz + Math.sin(a / 24 * Math.PI * 2) * r;
      if (Math.abs(x) > lim || Math.abs(z) > lim || !s.inside(x, z, 2)) continue;
      let bad = false;
      for (const ar of avoid) if (ar.contains(x, z, 1.8)) { bad = true; break; }
      if (bad) continue;
      for (const o of this.fleet) if (o !== truck && o !== d && o.root && Math.hypot(o.root.position.x - x, o.root.position.z - z) < (o.radius || 2) + 1.6) { bad = true; break; }
      if (bad) continue;
      const go = this.goes(truck, x, z);
      if (go < 0.45) continue;   // a wheeled truck would bog down or slide there
      const sc = -s.heightAt(x, z) - r * 0.03 + go * 0.6;
      if (sc > bs) { bs = sc; best = { x, z }; }
    }
    if (!best) return null;
    showAuto(d, pileAxes(best.x, best.z, I.cx, I.cz));   // the spot the crew picked shows as the team's flag (teamup.js)
    let ux = best.x - I.cx, uz = best.z - I.cz; const dl = Math.hypot(ux, uz) || 1; ux /= dl; uz /= dl;
    return [0, 2.4, -2.4].map((o) => ({ x: clamp(best.x - uz * o, -lim, lim), z: clamp(best.z + ux * o, -lim, lim), cells: null }));
  }
  spotsRegion(zone) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const s of zone) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); z0 = Math.min(z0, s.z); z1 = Math.max(z1, s.z); }
    const e = 2.4;
    return Region.from([{ x: x0 - e, z: z0 - e }, { x: x1 + e, z: z0 - e }, { x: x1 + e, z: z1 + e }, { x: x0 - e, z: z1 + e }], this.sand.size);
  }

  // ------------------------------------------------------------------ before the dig: rocks and trees
  beforeDig(C) {
    const d = C.dig, A = d.area, P = this.props();
    // rocks lying in the painted area: the rock breaker cracks them first (the digger waits on those spots)
    if (P && A) {
      C.rocks = P.toys.filter((t) => t.st === 'out' && /boulder|rock/.test(t.k) && A.contains(t.x, t.z, 0.8)).slice(0, 4);
      if (C.rocks.length) {
        const I = A.info(), rb = this.pick(['rockbreaker'], I.cx, I.cz);
        if (rb) {
          for (const r of C.rocks) rb.command({ x: r.x, y: 0, z: r.z });
          C.breaker = rb;
          this.say('call', d, rb);
          this.stats.breaks++;
          this.phase('dig', 'break', [rb]);
        }
      }
    }
    // HOOK (src/feller.js): standing trees are felled first by a feller buncher (kind 'feller') when the fleet has one
    // and there are trees in the patch. It stacks the logs on a deck and calls the log truck itself (its autoHaul);
    // the digger holds on spots near where it is cutting. With no feller (outside the preserve) the excavator's own
    // bucket tips the trees as it digs (fell.js), so this phase is simply skipped.
    if (A) {
      const I = A.info(), f = this.pick(['feller'], I.cx, I.cz);
      const trees = f && typeof f.treesIn === 'function' ? f.treesIn(A).length : 0;
      if (f && trees && (typeof f.fellArea === 'function' ? f.fellArea(copyRegion(A)) : f.workArea(copyRegion(A)))) {
        if (f.area) quiet(f.area);
        C.feller = f;
        this.say('call', d, f);
        this.stats.fells++;
        this.phase('dig', 'fell', [f]);
        // a feller that does not call its own truck: a free log truck fetches the logs once it is done (a chain)
        if (f.autoHaul === false) this.chain(copyRegion(A), ['logs'], f, 'clear', f);
      }
    }
  }
  breakTick(C) {
    if (C.breaker && !this.busy(C.breaker)) { this.say('clear', C.breaker, C.dig); C.breaker = null; }
  }
  props() {
    const f = this.fleet;
    if (f.props && f.props.toys) return f.props;
    if (f._props && f._props.toys) return f._props;
    const c = f.find((o) => o.props && o.props.toys);
    return c ? c.props : null;
  }

  // ------------------------------------------------------------------ the swing zone
  zonesTick() {
    this.zones.length = 0;
    for (const m of this.fleet) {
      if (m.kind !== 'excavator' || m.state !== 'digging') continue;
      const p = m.root.position, Z = { owner: m, x: p.x, z: p.z, r: SWING_R };
      this.zones.push(Z); this.lastZone.set(m, Z);
    }
    // machines that waited at an edge: when they are clear (or the zone is gone), the digger says "all clear"
    for (const m of this.fleet) {
      const w = m._swing;
      if (!w) continue;
      const live = this.zones.find((z) => z.owner === w.z.owner);
      const p = m.root.position, out = Math.hypot(p.x - w.z.x, p.z - w.z.z) > w.z.r + 1;
      if (!live || out || w.t > WAIT_MAX) {
        if (!live && !w.told && w.t > 0.4) { w.told = true; this.say('clear', w.z.owner, m); this.stats.clears++; }
        if (out || this.now - w.at > 20) m._swing = null;
      }
    }
  }
  // the machines that may be inside a digger's swing: the truck being loaded, its crew leaving, its helpers
  exempt(m, owner) {
    if (m.kind === 'worker' || m.kind === 'crane' || m.helping === owner || owner.helping === m) return true;
    const C = this.crews.get(owner);
    if (C && C.trucks.includes(m)) { const r = this.role(C, m); return r === 'load' || r === 'haul'; }
    return false;
  }
  // moveBy asks before every move (vehicles.js): 0 stops at the edge of a swinging excavator's reach, 1 goes on
  swingGate(m, d, dh) {
    if (!this.zones.length || !d) return 1;
    const p = m.root.position;
    for (const Z of this.zones) {
      if (Z.owner === m) continue;
      const r = Z.r + (m.radius || 1.5) * 0.5;
      const dx0 = p.x - Z.x, dz0 = p.z - Z.z;
      if (Math.abs(dx0) > r + 2 || Math.abs(dz0) > r + 2) continue;
      const h = m.heading + dh * 0.5, nx = p.x + Math.sin(h) * d, nz = p.z + Math.cos(h) * d;
      const d1 = Math.hypot(nx - Z.x, nz - Z.z);
      if (d1 >= r || d1 >= Math.hypot(dx0, dz0) - 1e-5) continue;   // outside, or moving out: fine
      if (this.exempt(m, Z.owner)) continue;
      let w = m._swing;
      if (!w || w.z.owner !== Z.owner) {
        w = m._swing = { z: Z, t: 0, at: this.now, told: false };
        this.say('wait', Z.owner, m);
        this.stats.swingWaits++;
      }
      w.z = Z;
      w.t += m.dt || 1 / 60;
      if (w.t > WAIT_MAX) continue;   // waited long enough: on it goes, carefully
      return 0;
    }
    return 1;
  }
  // a machine waiting at the digger's swing edge, or driving through its reach right now
  passing(d) {
    const Z = this.lastZone.get(d);
    if (!Z) return false;
    for (const m of this.fleet) {
      if (m === d || !m.root || m.parked) continue;
      if (m._swing && m._swing.z.owner === d && m._swing.t <= WAIT_MAX && this.now - m._swing.at < 20) return true;
      if (!m.drive || this.exempt(m, d)) continue;
      const p = m.root.position;
      if (Math.hypot(p.x - Z.x, p.z - Z.z) < Z.r && Math.abs(m.v || 0) > 1e-4) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ after the work: spread, wet, roll
  // a dump truck filling a painted patch: once all its loads have landed, the fill is spread, wetted and rolled
  fillTick() {
    for (const m of this.fleet) {
      if (m.kind !== 'dumptruck') continue;
      const j = m.job;
      if (j && j.kind === 'bring' && j.area && !j.build) this.fills.set(m, j.area);
    }
    for (const [m, a] of this.fills) {
      const j = m.job;
      if (j && j.kind === 'bring' && j.area === a) continue;
      this.fills.delete(m);
      if (j || !a || !a.list.length || m.parked) continue;   // the child sent it elsewhere: not a finished fill
      this.chain(copyRegion(a), ['spread', 'wet', 'roll'], m, 'fill');
    }
  }
  chain(reg, steps, from, what, after = null) {
    if (!reg || !reg.count) return;
    quiet(reg);
    this.chains.push({ reg, steps, i: 0, m: null, from, what, after, t: 0, waitT: 0 });
  }
  // one phase at a time: the next machine only starts when the one before has finished (the roller waits for the spread)
  chainTick(ch) {
    if (ch.after) { if (this.busy(ch.after) && (ch.t += TICK) < 240) return false; ch.after = null; }
    if (ch.m) {
      const m = ch.m;
      ch.t += TICK;
      const on = m.area === ch.reg && !m.parked && (this.busy(m) || m.state === 'waking');
      if (on && ch.t < 150) return false;
      ch.from = m; ch.m = null; ch.i++;
    }
    if (ch.i >= ch.steps.length) return true;
    const step = ch.steps[ch.i];
    const kind = { spread: 'bulldozer', wet: 'watertruck', roll: 'roller', logs: 'logtruck' }[step];
    const I = ch.reg.info();
    const m = this.pick([kind], I.cx, I.cz);
    if (!m) {
      if ((ch.waitT += TICK) > 10) { ch.i++; ch.waitT = 0; }   // nobody free for this one: on to the next
      return false;
    }
    ch.waitT = 0; ch.t = 0;
    if (!m.workArea(ch.reg)) { ch.i++; return false; }
    if (m.area) quiet(m.area);
    ch.m = m;
    if (ch.from && !ch.from.parked) { this.say('turn', ch.from, m); this.stats.turns++; }
    this.phase(ch.what, step, [m]);
    return false;
  }

  // ------------------------------------------------------------------ quick builds (buildjob.js)
  phase(job, part, machines) { this.stats.phases.push(`${job}:${part}`); if (this.stats.phases.length > 60) this.stats.phases.shift(); }
  phaseStart(J, p, machines) {
    this.phase(J.id, p.id, machines);
    const B = this.builds.get(J) || { last: [] };
    this.builds.set(J, B);
    // the hand-over on the radio: the machine that finished the part before calls the next one in
    const from = B.last.find((m) => !m.parked && !asleep(m)), to = machines && machines[0];
    if (from && to && from !== to) { this.say('turn', from, to); this.stats.turns++; }
  }
  phaseEnd(J, p, state) {
    this.stats.phases.push(`${J.id}:${p.id}:${state}`);
    const B = this.builds.get(J) || { last: [] };
    if (p.machines && p.machines.length) B.last = p.machines.slice();
    this.builds.set(J, B);
  }
}
