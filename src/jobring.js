// The job ring: a few big round picture buttons beside the picked machine (next to its STOP sign) that choose what
// the next painted patch asks that machine to do (a tap on the ground is only ever a move, input.js; tapJob stays for
// callers that want a job at one spot). Only the jobs a machine can really do are shown, the one in
// use is lit, and a machine with only one natural job (bulldozer, grader, roller, water truck, crane) shows
// none: its STOP stands alone. The cement mixer's ring is what it pours (pourpick.js): cement, sand, soil, gravel,
// clay, rock or water; the lit one is what its next painted patch pours.
//   Dig  : take sand away here (the machine's own dig; a dump truck calls a free digger over and carries the sand off)
//   Fill : bring sand and drop it here (a loader or skid steer scoops it from high ground nearby; a dump truck brings a
//          load, filled by a digger it calls over: what its tap always did)
//   Dump : tip what the dump truck carries right here (nobody is called to fill it)
//   Load : dig here and put the sand in a truck (a free empty dump truck is called over to carry it away)
// The buttons are plain DOM over the game, moved only when the machine moves on screen, so an idle site stays idle.
// The job logic (tapJob, areaJob) only uses the shared Machine API and team.js, so it can be tested without a page.
import * as THREE from 'three';
import { Machine } from './vehicles.js';
import { Region, PAINT_R } from './region.js';
import { DIGGERS, recruit, letGo, sourceSpot, areasOf } from './team.js';
import { machineCursorId } from './cursors.js';
import { POUR_JOBS, POUR_SLOT, POUR_LABEL, POUR_TIP, POUR_COLORS, POUR_PICS } from './pourpick.js';
import { setDrop, sandSpots } from './teamup.js';   // Drop spot: the team's unload flag (teamup.js)

// the jobs each kind of machine shows, its natural job first (that one is lit until another is picked)
const JOBS = {
  excavator: ['dig', 'load', 'drop'],   // Drop spot (a flag): where this digger's trucks tip their loads
  backhoe: ['dig', 'load', 'drop'],
  loader: ['dig', 'fill', 'load'],
  skidsteer: ['dig', 'fill', 'load'],
  dumptruck: ['fill', 'dump', 'dig', 'drop'],
  logtruck: ['load', 'drop'],   // Load: fetch the logs and sticks here onto the bunk; Drop spot: where its loads go
  mixer: POUR_JOBS,             // what it pours (cement, the drum's own mix, first)
  feller: ['fell', 'stack', 'drop'],   // Cut: fell the trees here and stack the logs; Stack: only gather the logs lying here
};
export function jobsFor(m) { return (m && JOBS[m.kind]) || []; }

// where each job sits round the machine (degrees on screen, -90 is straight up where the STOP is), so a job keeps
// its place from machine to machine
const SLOT = { dig: -150, fill: -30, load: 165, dump: 15, fell: -150, stack: 165, drop: 60, ...POUR_SLOT };
const LABEL = { dig: 'Dig', fill: 'Fill', dump: 'Dump', load: 'Load', fell: 'Cut', stack: 'Stack', drop: '', ...POUR_LABEL };   // drop: picture only
const TIP = { dig: 'Dig: take sand away here', fill: 'Fill: bring sand here', dump: 'Dump: tip the load here', load: 'Load: put the sand in a truck',
  fell: 'Cut: fell the trees here and stack the logs', stack: 'Stack: gather the logs lying here',
  drop: 'Drop spot: tap where this team unloads (tap the flag again to take it away)', ...POUR_TIP };
const MAX_TAPS = 8;
const FILL_TRIPS = { loader: 2, skidsteer: 3 };

// ------------------------------------------------------------------ the jobs themselves
// ctx: { fleet, sand, paint } (paint: the PaintLayer, for the painted patch). Each returns true if the machine took it.

// a tap (world point w) with job `job`
export function tapJob(m, job, w, ctx) {
  const jobs = jobsFor(m);
  if (job === 'drop' && jobs.includes('drop')) return dropJob(m, w.x, w.z, ctx);
  if (m.setPour) { if (jobs.includes(job)) m.setPour(job); return m.command(w); }   // the mixer: pour that here
  if (m.ringTap && jobs.includes(job) && job !== jobs[0]) return m.ringTap(job, w);   // a machine that does its own jobs (feller.js)
  if (!jobs.length || !jobs.includes(job) || job === jobs[0]) return m.command(w);
  if (job === 'load') return m.workArea(dab(m, w, ctx));
  if (job === 'fill') return fillHere(m, [{ x: w.x, z: w.z }], ctx, null, FILL_TRIPS[m.kind] || 2);
  if (job === 'dump') return dumpHere(m, w.x, w.z);
  if (job === 'dig') return sendDigger(m, dab(m, w, ctx), ctx);
  return m.command(w);
}

// a painted patch (a Region) with job `job`; looks after the paint (kept on show while it is worked, else faded)
export function areaJob(m, job, reg, ctx) {
  const P = ctx.paint, jobs = jobsFor(m);
  if (job === 'drop' && jobs.includes('drop')) { const I = reg.info(); if (P) P.drop(reg); return dropJob(m, I.cx, I.cz, ctx); }
  if (m.setPour && jobs.includes(job)) m.setPour(job);   // the mixer: pour that over the patch
  if (m.ringArea && jobs.includes(job) && job !== jobs[0]) {   // a machine that does its own jobs (feller.js)
    if (!m.ringArea(job, reg)) return false;
    if (P && m.area !== reg) P.forget(reg);
    return true;
  }
  if (!jobs.length || !jobs.includes(job) || job === jobs[0] || job === 'load' || m.setPour) {
    if (!m.workArea(reg)) return false;
    if (P && m.area !== reg) P.forget(reg);   // joined an area it is already working: that one shows it
    return true;
  }
  if (job === 'dig') return sendDigger(m, reg, ctx);
  if (job === 'dump') {
    const I = reg.info();
    if (P) P.drop(reg);
    return dumpHere(m, I.cx, I.cz);
  }
  if (job === 'fill') {
    // one bucketful for each part of the patch; the patch stays painted (as this machine's area) until each is tipped
    const own = !m.area || m.area.finished;
    const drops = reg.cover(m.kind === 'skidsteer' ? 1.4 : 2.0, 6, 1.5);
    if (own) reg.assign(drops);
    const ok = fillHere(m, drops, ctx, own ? reg : null, 1);
    if (P && (!ok || !own)) P.drop(reg);
    return ok;
  }
  return false;
}

// Drop spot (teamup.js): plant this machine's unload flag here (a tap on its own flag takes it away). The team's
// loads go there from now on: the feller's and its log truck's logs (feller.js dropSpot), a digger's trucks' sand
// (foreman.js dumpSpots, vehicles.js haulAway). A loaded truck with nothing else to do takes its load there now.
export function dropJob(m, x, z, ctx) {
  if (m.parked) return false;
  const [cx, cz] = m.clampXZ ? m.clampXZ(x, z, 1) : [x, z];
  const f = setDrop(m, cx, cz, { from: workFrom(m) });
  if (!f) return true;
  const idle = !m.helping && !(m.orders && m.orders.length) && !m.target;
  if (m.kind === 'logtruck' && m.cargo && m.cargo.length && idle) {
    if (Machine.prototype.command.call(m, new THREE.Vector3(cx, 0, cz))) { const o = m.orders[m.orders.length - 1] || m.target; if (o) { o.drop = true; o.pile = f; } }
  } else if (m.kind === 'dumptruck') {
    if (m.job && m.job.kind === 'away') { m.dumpZone = sandSpots(f, ctx.sand); m.dumpNext = 0; }
    else if (!m.job && m.load > m.capacity * 0.1 && idle) dumpHere(m, cx, cz);
  }
  return true;
}
// where a machine's work is, for which way its loads come in to the flag
function workFrom(m) {
  const w = m.deck || (m.helping && m.helping.deck) || (m.job && m.job.mate && m.job.mate.area ? m.job.mate.area : null) || m.area;
  if (w && w.info) { const I = w.info(); return { x: I.cx, z: I.cz }; }
  if (w && w.x !== undefined) return { x: w.x, z: w.z };
  return m.root.position;
}

// a round dab of paint where a tap landed, about as wide as the machine works
function dab(m, w, ctx) {
  const reg = new Region(ctx.sand.size);
  reg.stamp(w.x, w.z, (PAINT_R[m.kind] || 1.1) * 1.25, 0.6);
  if (!reg.count) reg.stamp(w.x, w.z, 2, 0);
  return reg;
}

// Fill (loader, skid steer): scoop from the high ground round each drop spot and tip it there. `area`: the painted
// Region these drops belong to (it becomes the machine's area and fades load by load), or null for a tap.
function fillHere(m, drops, ctx, area, trips) {
  if (m.parked) return false;
  const { sand, fleet } = ctx;
  const avoid = areasOf(fleet);
  if (area) avoid.push(area);
  const used = [], made = [];
  for (const d of drops) for (let k = 0; k < trips; k++) {
    const s = sourceSpot(sand, fleet, d.x, d.z, { r0: 3.2, r1: 8, step: 0.75, avoid, keep: [m], shun: used });
    if (!s) continue;
    used.push(s);
    const [x, z] = m.clampXZ(s.x, s.z, 0.5);
    const p = new THREE.Vector3(x, sand.heightAt(x, z), z);
    p.order = true; p.fill = true;
    const [dx, dz] = m.clampXZ(d.x, d.z, 0.5);
    p.dumpAt = { x: dx, z: dz };
    if (area) { p.area = true; if (d.cells) p.cells = d.cells; }
    made.push(p);
  }
  if (!made.length) return false;
  if (m.helping) letGo(m);   // the child's own order wins over helping a friend
  if (area) { m.area = area; }
  m.orders.push(...made);
  const taps = m.orders.filter((o) => !o.area);
  while (taps.length > MAX_TAPS) m.orders.splice(m.orders.indexOf(taps.shift()), 1);
  kick(m);
  return true;
}

// Dump (dump truck): drive here and tip the bed, whatever is in it (a plain order: no friend is called to fill it)
function dumpHere(m, x, z) {
  if (m.parked) return false;
  if (m.job && m.endJob) m.endJob();
  const n = m.orders.length;
  if (!Machine.prototype.command.call(m, new THREE.Vector3(x, 0, z))) return false;
  const o = m.orders.length > n ? m.orders[m.orders.length - 1] : m.target;
  if (o) o.drop = true;   // the marker shows a drop ring here, not a dig X
  return true;
}

// Dig (dump truck): a free digger comes and digs out the patch, and this truck carries the sand away
function sendDigger(truck, reg, ctx) {
  if (truck.parked || !reg || !reg.count || !truck.haulAway) return false;
  const I = reg.info();
  const d = recruit(ctx.fleet, I.cx, I.cz, DIGGERS);
  if (!d) { if (truck.honk) truck.honk(); if (ctx.paint) ctx.paint.drop(reg); return false; }
  truck.cancelOrders();
  d.haulMate = truck;              // so the digger does not call some other truck itself
  const ok = d.workArea(reg);
  d.haulMate = null;
  if (!ok) { if (ctx.paint) ctx.paint.drop(reg); return false; }
  if (ctx.paint && d.area !== reg) ctx.paint.forget(reg);
  truck.haulAway(d);
  return true;
}

// same as the end of Machine.command: wake it, or start on the new order if it is waiting
function kick(m) {
  m.idle = 0;
  if (m.state === 'asleep' || m.state === 'sleeping') m.wake();
  else if (m.state === 'ready') m.nextOrder();
}

// ------------------------------------------------------------------ the buttons
const O = '#2a2118', SAND = '#e8c58a', SANDD = '#c99d5a';
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g stroke="${O}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;
const grains = (pts) => pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${SAND}" stroke-width="1.6"/>`).join('');
const PICS = {
  // a digger's bucket lifting a scoop out of a hole
  dig: wrap(`<rect x="3" y="47" width="58" height="14" rx="6" fill="${SAND}"/><ellipse cx="33" cy="52" rx="15" ry="5" fill="#9b7646"/>
    <path d="M62 4 L46 16" stroke-width="8"/><path d="M62 4 L46 16" stroke="#f6b616" stroke-width="4.4"/>
    <path d="M29 15 Q47 12 50 29 L41 39 L28 37 Q23 27 29 15 Z" fill="#f6b616"/><path d="M29 17 Q38 8 49 16" fill="${SAND}"/>
    <path d="M30 37 L28 42.5 M35 38 L34 43.5 M40 38.5 L41 43.5" stroke-width="2.6"/>
    <path d="M12 38 L12 20" stroke-width="6"/><path d="M12 38 L12 20" stroke="#fff" stroke-width="2.8"/><path d="M4.5 23 L12 12.5 L19.5 23 Z" fill="#fff"/>`),
  // sand pouring down onto a growing heap
  fill: wrap(`<path d="M5 59 Q18 35 32 35 Q46 35 59 59 Z" fill="${SAND}"/><path d="M20 47 Q26 41 31 40" fill="none" stroke="#fff3d6" stroke-width="2"/>
    <path d="M32 4 L32 22" stroke-width="7"/><path d="M32 4 L32 22" stroke="#5ea53f" stroke-width="3.6"/><path d="M21 19 L32 31 L43 19 Z" fill="#5ea53f"/>
    ${grains([[17, 22, 2.2], [47, 20, 2.2], [13, 32, 1.8], [51, 31, 1.8]])}`),
  // a dump truck tipping its bed, sand sliding out onto a heap
  dump: wrap(`<path d="M0 62 Q6 48 14 48 Q21 48 25 62 Z" fill="${SAND}"/>
    <rect x="16" y="40" width="44" height="7" rx="2.5" fill="#3a3e45"/>
    <path d="M42 22 L56 22 Q60 22 60 26 L60 41 L42 41 Z" fill="#f6b616"/><path d="M46 25 L56 25 L56 32 L46 32 Z" fill="#a8dcf7"/>
    <path d="M6 14 L40 28 L36 41 L3 27 Z" fill="#d7262b"/><path d="M10 19 L36 30" stroke="#ff8a7a" stroke-width="1.8"/>
    ${grains([[7, 34, 2.2], [11, 40, 2], [5, 43, 1.8]])}
    <circle cx="26" cy="50" r="7" fill="#34383e"/><circle cx="26" cy="50" r="3" fill="#c3cad1"/>
    <circle cx="51" cy="50" r="7" fill="#34383e"/><circle cx="51" cy="50" r="3" fill="#c3cad1"/>`),
  // a bucket tipping sand into a truck's bed
  load: wrap(`<path d="M7 38 L57 38 L54 54 L10 54 Z" fill="#d7262b"/><path d="M13 38 Q32 27 51 38 Z" fill="${SAND}"/>
    <path d="M12 45 L52 45" stroke="#ff8a7a" stroke-width="1.8"/>
    <circle cx="19" cy="57" r="5" fill="#34383e"/><circle cx="45" cy="57" r="5" fill="#34383e"/>
    <path d="M17 4 L45 4 Q52 12 43 20 L21 20 Q12 12 17 4 Z" fill="#f6b616"/><path d="M19 6 L43 6" stroke="#ffd863" stroke-width="2"/>
    ${grains([[28, 25, 2.2], [35, 28, 2.2], [31, 32, 1.8]])}`),
};
// a tree with the felling head hugging its trunk (the head's round saw under it)
PICS.fell = wrap(`<rect x="3" y="55" width="58" height="7" rx="3.5" fill="#9fd07a"/>
    <path d="M24 56 L24 30" stroke-width="7"/><path d="M24 56 L24 30" stroke="#a8743f" stroke-width="3.6"/>
    <path d="M24 3 L39 26 L31 26 L42 38 L6 38 L17 26 L9 26 Z" fill="#5ea53f"/>
    <path d="M62 12 L40 24" stroke-width="7"/><path d="M62 12 L40 24" stroke="#f6b616" stroke-width="3.6"/>
    <rect x="31" y="22" width="13" height="27" rx="3" fill="#f6b616"/>
    <path d="M32 30 Q20 30 21 36 M32 41 Q20 41 21 47" fill="none" stroke-width="3.4"/>
    <ellipse cx="31" cy="52" rx="10" ry="3" fill="#c3cad1"/>`);
// a flag on a round pad with a little heap on it: "the loads go here"
PICS.drop = wrap(`<ellipse cx="32" cy="52" rx="27" ry="9" fill="#dcc8f7"/><ellipse cx="32" cy="52" rx="27" ry="9" fill="none" stroke-width="2.6"/>
    <path d="M30 41 Q40 31 50 41 Q52 46 46 47 L34 47 Q28 46 30 41 Z" fill="${SAND}"/>
    <path d="M19 52 L19 6" stroke-width="6"/><path d="M19 52 L19 6" stroke="#f1efe8" stroke-width="3"/>
    <path d="M20 7 L45 15 L20 24 Z" fill="#8e5cc8"/><circle cx="19" cy="5" r="3.5" fill="#8e5cc8"/>`);
// three logs lying side by side, their round ends showing
PICS.stack = wrap(`<rect x="3" y="55" width="58" height="7" rx="3.5" fill="#9fd07a"/>
    <path d="M10 51 L40 51 M18 37 L48 37 M26 51 L56 51" stroke-width="13"/><path d="M10 51 L40 51 M18 37 L48 37 M26 51 L56 51" stroke="#a8743f" stroke-width="9"/>
    <circle cx="40" cy="51" r="7" fill="#e7c28a"/><circle cx="48" cy="37" r="7" fill="#e7c28a"/><circle cx="56" cy="51" r="7" fill="#e7c28a"/>
    <circle cx="40" cy="51" r="2.5" fill="none" stroke-width="1.4"/><circle cx="48" cy="37" r="2.5" fill="none" stroke-width="1.4"/><circle cx="56" cy="51" r="2.5" fill="none" stroke-width="1.4"/>`);
const COLORS = { dig: ['#ffc78a', '#d9822a'], fill: ['#b8e59a', '#5ea53f'], dump: ['#ffb3a6', '#d65a4a'], load: ['#aedcf8', '#3f8fc4'],
  fell: ['#b8e59a', '#5ea53f'], stack: ['#f3d3a5', '#b9803f'], drop: ['#dcc8f7', '#8e5cc8'], ...POUR_COLORS };
Object.assign(PICS, POUR_PICS);

const CSS = `
.job-ring{position:fixed;left:0;top:0;width:0;height:0;z-index:11;pointer-events:none}
.job-ring[hidden]{display:none}
.job-ring button{all:unset;position:fixed;left:0;top:0;width:64px;height:64px;margin:-32px 0 0 -32px;box-sizing:border-box;border-radius:50%;
  border:3.5px solid #2a2118;background:var(--c);box-shadow:0 5px 0 var(--d),0 5px 0 2.5px #2a2118;cursor:pointer;pointer-events:auto;
  touch-action:none;-webkit-tap-highlight-color:transparent;display:flex;align-items:center;justify-content:center;transition:background .2s, transform .12s}
.job-ring button[hidden]{display:none}
.job-ring button::after{content:"";position:absolute;left:12px;right:12px;top:4px;height:10px;border-radius:10px;background:rgba(255,255,255,.45);pointer-events:none}
.job-ring button img{width:48px;height:48px;pointer-events:none;position:relative;z-index:1;transition:transform .12s}
.job-ring button span{position:absolute;left:50%;bottom:-17px;transform:translateX(-50%);padding:1px 7px;border-radius:9px;background:#2a2118;color:#fff8ec;
  font:800 11px/15px ui-rounded,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;white-space:nowrap;pointer-events:none;z-index:2}
.job-ring button.on{--c:#ffd84d !important;--d:#d48a06 !important;outline:4px solid #fff;outline-offset:2px}
.job-ring button:active img,.job-ring button.pressed img{transform:scale(.86)}
@media (hover:hover){.job-ring button:hover img{transform:scale(1.1)}}
@media (max-height:540px), (max-width:560px){
  .job-ring button{width:52px;height:52px;margin:-26px 0 0 -26px;border-width:3px;box-shadow:0 4px 0 var(--d),0 4px 0 2.5px #2a2118}
  .job-ring button img{width:40px;height:40px}
  .job-ring button span{font-size:10px;line-height:13px;bottom:-15px;padding:0 6px}
  .job-ring button.on{outline-width:3px}
}
`;

// Lay the buttons out round the selection box's screen rectangle `box` {l, t, r, b}: each job on its own slot of an
// ellipse that clears the box, kept apart from the STOP sign and each other, inside the view and above the tray.
// Returns [{x, y}] in job order, or null when the ring should hide (the machine is off screen or under the tray).
// avoid: other round things to keep clear of, [{x, y, r}] (the full screen button)
export function layoutRing({ box, jobs, B, view, stop = null, tray = null, avoid = [] }) {
  const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
  if (cx < view.l || cx > view.r || cy < view.t || cy > view.b) return null;
  if (tray && cx > tray.l && cx < tray.r && cy > tray.t) return null;
  const R = B / 2 + 4, g = R + 10, hw = (box.r - box.l) / 2, hh = (box.b - box.t) / 2;
  const rx = Math.max((hw + g) * 1.3, 2 * R + 46), ry = Math.max((hh + g) * 1.3, 2 * R + 12);
  const pts = jobs.map((j) => { const a = (SLOT[j] ?? 0) * Math.PI / 180; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
  const lab = 16;   // the little name under each button
  const x0 = view.l + R + 4, x1 = view.r - R - 4, y0 = view.t + R + 4, y1 = view.b - R - lab - 4;
  for (let it = 0; it < 6; it++) {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (stop) push(p, stop.x, stop.y, R + stop.r + 8);
      for (const a of avoid) push(p, a.x, a.y, R + a.r + 8);
      for (let k = 0; k < i; k++) push(p, pts[k].x, pts[k].y, 2 * R + lab * 0.5 + 6, pts[k]);
      p.x = Math.max(x0, Math.min(x1, p.x)); p.y = Math.max(y0, Math.min(y1, p.y));
      if (tray && p.x > tray.l - R && p.x < tray.r + R && p.y > tray.t - R - lab - 6) p.y = Math.max(y0, tray.t - R - lab - 6);
    }
  }
  return pts;
}
// move p (and q, if given, the other way) until they are at least d apart
function push(p, x, y, d, q = null) {
  let vx = p.x - x, vy = p.y - y;
  const l = Math.hypot(vx, vy);
  if (l >= d) return;
  if (l < 0.01) { vx = 1; vy = 0; } else { vx /= l; vy /= l; }
  const k = q ? (d - l) / 2 : d - l;
  p.x += vx * k; p.y += vy * k;
  if (q) { q.x -= vx * k; q.y -= vy * k; }
}

export class JobRing {
  // stop: the StopSign (the ring keeps clear of it); tray: the Toolbar; ctx: { fleet, sand, paint }; onPick(m, job)
  constructor({ camera, canvas, stop, tray, audio, ctx, onPick }) {
    Object.assign(this, { camera, canvas, stop, tray, audio, ctx, onPick });
    this.jobOf = new Map();   // machine -> the job picked for it (else its natural one)
    this.prev = new Map();    // machine -> its job before the Drop spot flag was picked (the flag is a one-tap job)
    this.machine = null; this.kind = '';
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.className = 'job-ring'; this.el.hidden = true;
    this.buttons = {};
    for (const j of Object.keys(PICS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.hidden = true; b.dataset.job = j;
      b.setAttribute('aria-label', TIP[j]); b.title = TIP[j];
      b.style.setProperty('--c', COLORS[j][0]); b.style.setProperty('--d', COLORS[j][1]);
      b.innerHTML = `<img alt="" src="data:image/svg+xml,${encodeURIComponent(PICS[j])}">` + (LABEL[j] ? `<span>${LABEL[j]}</span>` : '');
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.pick(j, b); });
      for (const t of ['pointerup', 'click', 'contextmenu']) b.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
      b.x = b.y = -1;
      this.el.appendChild(b);
      this.buttons[j] = b;
    }
    document.body.appendChild(this.el);
    this.small = window.matchMedia ? window.matchMedia('(max-height:540px), (max-width:560px)') : { matches: false };
    this.v = new THREE.Vector3(); this.rects = { t: -1 };
  }

  // the job a tap or a painted patch does for m now (null: m has no ring)
  job(m) {
    const jobs = jobsFor(m);
    if (!jobs.length) return null;
    const j = this.jobOf.get(m);
    return jobs.includes(j) ? j : jobs[0];
  }
  // the mouse cursor for m: its natural job's own picture, or the picked job's
  cursorId(m) {
    const j = this.job(m), jobs = jobsFor(m);
    if (!j || j === jobs[0] || m.setPour || j === 'drop') return machineCursorId(m.action);
    return j;
  }
  tap(m, w) { const j = this.job(m), ok = tapJob(m, j, w, this.ctx); if (j === 'drop') this.dropped(m, ok); return ok; }
  area(m, reg) { const j = this.job(m), ok = areaJob(m, j, reg, this.ctx); if (j === 'drop') this.dropped(m, ok); return ok; }
  // the flag is one tap: then the ring is back on the job it had before (a soft pop as the flag goes in)
  dropped(m, ok) {
    const back = this.prev.get(m);
    if (back && back !== 'drop') this.jobOf.set(m, back); else this.jobOf.delete(m);
    this.light(m);
    if (ok && this.audio && this.audio.ready && this.audio.bonk) this.audio.bonk(0.22, 1.5);
    if (this.onPick) this.onPick(m, this.job(m));
  }

  pick(j, b) {
    const m = this.machine;
    if (!m || !jobsFor(m).includes(j)) return;
    b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 160);
    if (this.audio && this.audio.ready && this.audio.tock) this.audio.tock();
    if (j === 'drop' && this.job(m) !== 'drop') this.prev.set(m, this.job(m));
    this.jobOf.set(m, j);
    if (m.setPour) m.setPour(j);   // the mixer's drum shows the pick at once
    this.light(m);
    if (this.onPick) this.onPick(m, j);
  }
  light(m) {
    const cur = this.job(m);
    for (const [j, b] of Object.entries(this.buttons)) {
      const on = j === cur;
      if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    }
  }

  // every frame from main (cheap: the DOM is only touched when something moved or changed).
  // m: the picked machine or null; frame: the selection box's world matrix; hs: its half size (padded); show: false hides
  update(m, frame, hs, show) {
    const jobs = jobsFor(m);
    const build = document.getElementById('buildPick');
    const on = !!(m && frame && show && jobs.length > 1 && !(build && !build.classList.contains('hide')));
    if (m !== this.machine) {
      this.machine = m;
      for (const [j, b] of Object.entries(this.buttons)) { const want = jobs.includes(j); if (b.hidden === want) b.hidden = !want; }
      if (m) this.light(m);
    }
    if (!on) { if (!this.el.hidden) this.el.hidden = true; return; }
    // screen rectangle of the selection box: its eight corners projected
    const now = performance.now(), R = this.rects;
    if (now - R.t > 400) {
      R.t = now;
      const c = this.canvas.getBoundingClientRect();
      R.view = { l: c.left, t: c.top, r: c.right, b: c.bottom, w: c.width, h: c.height };
      const T = this.tray;
      const tr = T && !T.tucked && T.el && !T.el.classList.contains('hide') ? T.el.getBoundingClientRect() : null;
      R.tray = tr && tr.width > 0 ? { l: tr.left, t: tr.top, r: tr.right, b: tr.bottom } : null;
      const fs = document.getElementById('fsBtn'), f = fs && !fs.hidden && fs.getBoundingClientRect ? fs.getBoundingClientRect() : null;
      R.avoid = f && f.width > 0 ? [{ x: (f.left + f.right) / 2, y: (f.top + f.bottom) / 2, r: Math.max(f.width, f.height) / 2 }] : [];
    }
    const V = R.view, v = this.v;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (let k = 0; k < 8; k++) {
      v.set(k & 1 ? hs.x : -hs.x, k & 2 ? hs.y : 0, k & 4 ? hs.z : -hs.z).applyMatrix4(frame).project(this.camera);
      const sx = V.l + (v.x + 1) / 2 * V.w, sy = V.t + (1 - v.y) / 2 * V.h;
      if (sx < l) l = sx; if (sx > r) r = sx; if (sy < t) t = sy; if (sy > b) b = sy;
    }
    const S = this.stop, stop = S && S.el && !S.el.hidden && S.x > 0 ? { x: S.x, y: S.y, r: this.small.matches ? 30 : 36 } : null;
    const B = this.small.matches ? 52 : 64;
    const pts = layoutRing({ box: { l, t, r, b }, jobs, B, view: V, stop, tray: R.tray, avoid: R.avoid });
    if (!pts) { if (!this.el.hidden) this.el.hidden = true; return; }
    if (this.el.hidden) this.el.hidden = false;
    jobs.forEach((j, i) => {
      const bt = this.buttons[j], p = pts[i];
      if (Math.abs(p.x - bt.x) > 0.5 || Math.abs(p.y - bt.y) > 0.5) {
        bt.x = p.x; bt.y = p.y;
        bt.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    });
  }
}
