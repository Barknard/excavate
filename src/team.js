// Machines that call a friend to help. Only idle machines are ever asked (nothing to do, not parked, not already
// helping), at most one helper per job, and a child's own order to a helper always wins: it lets go of the job at once.
//   dump truck sent somewhere  -> the nearest free digger (wheel loader, excavator, skid steer, backhoe) comes and fills it,
//                                 the truck hauls each load to where it was sent and comes back until the job is done
//   digger given a painted area -> a free empty dump truck comes to carry the sand away (to a low spot nearby)
//   cement mixer with an empty drum -> a free wheel loader or skid steer tops the drum up
// A helper's orders carry .help = the machine it is helping; the helper holds still before each scoop until that
// machine says readyForLoad(helper). Everything here runs a few times a second at most and costs next to nothing.
import * as THREE from 'three';
import { Region } from './region.js';

export const DIGGERS = ['loader', 'excavator', 'skidsteer', 'backhoe'];
export const BUCKETERS = ['loader', 'skidsteer'];
// how much sand one helper order brings (a loader or excavator scoop, a backhoe's three bites)
export const YIELD = { loader: 28, excavator: 46, skidsteer: 15, backhoe: 40 };

const asleep = (m) => m.state === 'asleep' || m.state === 'sleeping';
export const awake = (m) => !!m && !m.parked && !asleep(m);

// free to be asked: nothing to do, not parked, not on anyone's team (the child's own pairings too: teamup.js assist),
// no work area of its own
export function isFree(m) {
  if (!m || m.parked || m.parkWanted || m.helping || m.job || m.haulMate || m.area || m.assisting) return false;
  if ((m.orders && m.orders.length) || m.target || m.queued) return false;
  return asleep(m) || m.state === 'ready';
}

// the nearest free machine of one of these kinds
// diggers that load a truck where they stand are the better friends: a bucket machine has to drive every scoop over
const PREFER = { excavator: 1, backhoe: 1.2, loader: 2.2, skidsteer: 2.6 };
export function recruit(fleet, x, z, kinds, ok = null) {
  let best = null, bd = Infinity;
  for (const m of fleet) {
    if (!kinds.includes(m.kind) || !isFree(m) || (ok && !ok(m))) continue;
    const p = m.root.position, d = Math.hypot(p.x - x, p.z - z) * (PREFER[m.kind] || 1);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

// say hello: wake it (its beacon comes on) or, if it is already running, a little rev; and the dotted link
export function greet(fleet, a, b) {
  if (asleep(b)) b.wake();
  else { b.shake = Math.max(b.shake || 0, 0.35); if (b.voice && b.voice.rev) b.voice.rev(); }
  b.idle = 0;
  if (fleet && typeof fleet.onTeam === 'function') fleet.onTeam(a, b);
  if (fleet && fleet.radio) fleet.radio.event('call', a, b);   // a calls b on the walkie-talkie (radio.js)
}

// an order for a helper (not the child's): dig at (x, z) for `partner`
export function helpOrder(m, x, z, partner) {
  const p = new THREE.Vector3(x, m.sand.heightAt(x, z), z);
  p.order = true; p.help = partner;
  m.orders.push(p);
  m.idle = 0;
  if (asleep(m)) m.wake();
  else if (m.state === 'ready') m.nextOrder();
}

// the helper stops helping: its waiting help orders go (a scoop already under way finishes)
export function letGo(m) {
  if (!m) return;
  const was = m.helping;
  m.helping = null;
  if (m.orders) for (let i = m.orders.length - 1; i >= 0; i--) if (m.orders[i].help) m.orders.splice(i, 1);
  if (was && was.job && was.job.mate === m) was.job.mate = null;
  if (was && m.fleet && m.fleet.radio) m.fleet.radio.event('bye', m, was);   // a little "see you" on the radio
}

// a dump truck of digger m's team (carrying m's sand away, or being filled by m) that is awake and not parked: one is
// on its way, or will be back. A digger with a full bucket waits for it rather than tip the load beside the dig.
export function truckComing(m) {
  if (!m.fleet) return false;
  for (const o of m.fleet) {
    if (o === m || !o.capacity || typeof o.canReceive !== 'function' || o.parked || o.parkWanted || asleep(o)) continue;
    if ((o.job && o.job.mate === m) || m.haulMate === o || m.helping === o) return true;
  }
  return false;
}

// all the painted areas of the fleet (helpers do not dig in them, haulers do not dump in them unless sent there)
export function areasOf(fleet) {
  const out = [];
  for (const m of fleet) if (m.area) out.push(m.area);
  return out;
}

// a good place to dig for sand: the highest ground in a ring round (cx, cz), clear of painted areas and other machines
export function sourceSpot(sand, fleet, cx, cz, { r0 = 0, r1 = 8, step = 1, avoid = [], keep = [], from = null, lowest = false, shun = null } = {}) {
  let best = null, bs = -Infinity;
  const lim = sand.size / 2 - 3;
  for (let dz = -r1; dz <= r1; dz += step) for (let dx = -r1; dx <= r1; dx += step) {
    const d = Math.hypot(dx, dz);
    if (d < r0 || d > r1) continue;
    const x = cx + dx, z = cz + dz;
    if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
    let bad = false;
    for (const a of avoid) if (a.contains(x, z, 1.8)) { bad = true; break; }
    if (bad) continue;
    if (shun) for (const q of shun) if (Math.hypot(q.x - x, q.z - z) < 3) { bad = true; break; }
    if (bad) continue;
    for (const m of fleet) {
      if (keep.includes(m)) continue;
      const p = m.root.position;
      if (Math.hypot(p.x - x, p.z - z) < (m.radius || 1.8) + 1.4) { bad = true; break; }
    }
    if (bad) continue;
    const h = sand.heightAt(x, z);
    let s = lowest ? -h : h;
    s -= (from ? Math.hypot(x - from.x, z - from.z) : d) * 0.03;
    if (s > bs) { bs = s; best = { x, z }; }
  }
  return best;
}

// where a truck that carries sand away from a painted area should tip it: low ground a little way off
export function haulAwaySpots(sand, fleet, area) {
  const I = area.info();
  const rad = Math.max(I.amax - I.amin, I.bmax - I.bmin) / 2;
  const s = sourceSpot(sand, fleet, I.cx, I.cz, { r0: rad + 5, r1: rad + 10, step: 1.5, avoid: areasOf(fleet), lowest: true });
  if (!s) return [];
  // three spots side by side so the loads spread instead of towering
  let ux = s.x - I.cx, uz = s.z - I.cz; const d = Math.hypot(ux, uz) || 1; ux /= d; uz /= d;
  const lim = sand.size / 2 - 2.5;
  return [0, 2.4, -2.4].map((o) => ({ x: Math.max(-lim, Math.min(lim, s.x - uz * o)), z: Math.max(-lim, Math.min(lim, s.z + ux * o)) }));
}

// keeps the fleet's painted areas honest: an area whose machine has nothing left to do there fades away
export function tickAreas(fleet) {
  for (const m of fleet) {
    const a = m.area;
    if (!a) continue;
    let busy = !!(m.target && m.target.area) || !!(m.job && m.job.area === a);
    if (!busy && m.orders) for (const o of m.orders) if (o.area) { busy = true; break; }
    if (!busy) {
      // a patch two machines share (teamup.js assist) stays on show while the other one still works it
      const other = fleet.some((o) => o !== m && o.area === a && ((o.target && o.target.area) || (o.orders && o.orders.some((q) => q.area))));
      if (!other) a.finishAll();
      m.area = null; if (m.keepClear === a) m.keepClear = null;
    }
  }
}

// the cells of a new stroke that still need work: not painted yet, or painted and already worked
export function freshPart(stroke, area) {
  const r = new Region(stroke.size, stroke.ox, stroke.oz);
  for (const c of stroke.list) { const k = area.mapCell(stroke, c); if (k < 0 || !area.on[k] || area.want[k] < 0.5) r.add(c); }
  r.version++;
  return r;
}
