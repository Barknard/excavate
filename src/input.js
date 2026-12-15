// Touch handling for very small hands.
// The tool bar picks what a finger does: one of four hand tools, or one of the machines.
//  Hand tools
//   - Shovel: press to scoop a big shovelful (drag to keep digging until it is full), the load rides along
//     with your finger, let go to drop it. A quick tap scoops; the next tap drops it there.
//   - Push: drag to shove the sand along like a blade; a pile builds up in front.
//   - Bucket: drag (or hold still) to pour new sand; a quick tap stamps a wet sand tower.
//   - Water: hold or drag to pour water; it runs downhill into holes and trenches.
//  A machine
//   - tap the sand: a move. The machine just drives there (no digging, dumping or other job); a newer tap replaces a
//     move still waiting, and turns a move under way to the new spot. The tower crane swings its hook over there.
//   - drag: spray a fat stroke of orange marking paint; let go and the machine works exactly the painted patch
//     (painting again while it works adds to the patch). This is the only way to give a machine a job: the one lit
//     on its job ring (jobring.js: Dig, Fill, Dump or Load), or its own job for a machine with no ring. A tiny wobble
//     of a stroke is just a move. A machine that only works some ground (feller buncher: trees, rock breaker: rock)
//     paints grey where it can't work, keeps only the orange part, and takes no job (a soft knock) when none is
//     orange. The tower crane paints nothing: its drag hooks or sets down where the finger lifts.
//  Anywhere
//   - tap a machine: select it (and wake it). Tap it again for a friendly rev.
//   - two fingers: pinch to zoom, drag to look around. Mouse: wheel zooms, right or middle drag looks around,
//     arrow keys or WASD look around, + and - zoom, [ and ] change the tool size, 1 to 4 pick a hand tool.
//   - two fingers held in the top-left corner for 2 seconds: the grown-up panel
//   - one finger tapping the top corners right, left, right, left (each tap within 1.5 s): a new day.
//     The clock starts over, the sun comes back up and the sleepy moon goes away. Grown-ups only.
// Palms and the bottom edge (where iPad gestures live) are ignored.
import * as THREE from 'three';
import { cursorFor, machineCursorId } from './cursors.js';
import { GROUND } from './sim.js';
import { PAINT_R } from './region.js';

// hand tool sizes (world units of radius). The default is L: a big shovel.
export const BRUSHES = { S: 0.3, M: 0.5, L: 0.8, XL: 1.3 };
export const SIZES = ['S', 'M', 'L', 'XL'];
export const TOOLS = ['shovel', 'push', 'bucket', 'water'];

const COMBO = ['R', 'L', 'R', 'L'], COMBO_GAP = 1500;
const TAP_MS = 450, TAP_PX = 12, HOLD_MS = 2000, CORNER_PX = 140, EDGE_PX = 34, PALM_PX = 75;
const SAND_COLOR = new THREE.Color(0xe3c286), WET_COLOR = new THREE.Color(0xb08f5c);
// the shovel's load, dry and wet, for each kind of ground (sand, soil, gravel, clay, and the rest of GROUND)
const LOAD_COLOR = GROUND.map((g, q) => q === 0 ? [SAND_COLOR, WET_COLOR] : [new THREE.Color(g.gcol[0]), new THREE.Color(g.gcol[2])]);

export class Input {
  constructor({ canvas, camera, sand, fleet, scenery, audio, marker, particles, hooks }) {
    Object.assign(this, { canvas, camera, sand, fleet, scenery, audio, marker, particles, hooks });
    this.pinch = null;
    this.ptrs = new Map();
    this.ray = new THREE.Raycaster();
    this.v2 = new THREE.Vector2();
    this.asleep = false;        // after sunset
    this.lastSleepy = 0;
    this.holdTimer = null;
    this.combo = { step: 0, t: 0 };
    this.fingerLevel = 0; this.scrapeLevel = 0; this.pourLevel = 0; this.waterLevel = 0;
    this.brushName = 'L';
    this.sel = 'shovel';        // a tool name or a machine
    this.hover = null;          // where the mouse is over the sand, for the brush ring
    this.workHint = null;       // under the mouse, can the picked machine work there (true / false; null: no hint)
    this.cursor = '';
    this.keys = new Set();
    // the shovel's load
    this.carry = 0; this.carryMoist = 0; this.carryAt = null;
    // kind of ground on the shovel, and the kind the bucket pours (0 sand, 1 soil, 2 gravel, 3 clay, 6 rock); carryK:
    // how much of each kind the shovel holds (every kind, so the preserve's snow or a scoop of rock counts too)
    this.carryMat = 0; this.bucketMat = 0; this.carryK = new Float32Array(GROUND.length);
    this.load = this.makeLoad();
    this.updateCursor(null);
    const opt = { passive: false };
    canvas.addEventListener('pointerdown', (e) => this.down(e), opt);
    canvas.addEventListener('pointermove', (e) => this.move(e), opt);
    canvas.addEventListener('pointerup', (e) => this.up(e), opt);
    canvas.addEventListener('pointercancel', (e) => this.cancel(e), opt);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // stop iOS double-tap zoom and long-press callouts
    for (const t of ['touchstart', 'touchmove', 'touchend', 'gesturestart']) canvas.addEventListener(t, (e) => e.preventDefault(), opt);
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'p') hooks.openParent();
      if (k === '[' || k === ']') {
        hooks.setBrush(Math.max(0.25, Math.min(1.6, this.brushR * (k === ']' ? 1.25 : 0.8))));
      }
      if (k === '+' || k === '=') hooks.zoomBy(1 / 1.2);
      if (k === '-' || k === '_') hooks.zoomBy(1.2);
      if (k === '1' || k === '2' || k === '3' || k === '4') hooks.select(TOOLS[+k - 1]);
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) { this.keys.add(k); hooks.wake(); e.preventDefault(); }
      if (k === 'Escape') this.marker.cancel();
    });
    window.addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; this.keys.delete(k); });
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.hooks.panelOpen()) return;
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      hooks.zoomBy(Math.exp(Math.max(-200, Math.min(200, d)) * 0.0015));
    }, opt);
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.workHint = null; this.craneHint = null; });
  }

  // ---------- picking ----------
  // on the ground where a machine can be sent: inside the sandbox, or anywhere on the preserve's map
  onMap(w) {
    if (!w) return false;
    const s = this.sand;
    if (s.inside(w.x, w.z, 0.05)) return true;
    const b = (s.bound || 0) - 1;
    return !!s.far && b > 0 && Math.abs(w.x) < b && Math.abs(w.z) < b;
  }
  worldAt(px, py) {
    const r = this.canvas.getBoundingClientRect();
    this.v2.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.v2, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    // march down the ray from just above the tallest sand until it goes under the surface
    const yTop = this.sand.yTop || 12.0;   // yTop: the preserve's tallest ground (sim.js leaves it unset)
    if (d.y >= -1e-4) return null;
    let t = (o.y - yTop) / -d.y;
    // a dune taller than yTop: start the march higher up the ray, above it
    for (let k = 0; k < 8 && t > 0; k++) {
      const q = this.v3 || (this.v3 = new THREE.Vector3());
      q.copy(o).addScaledVector(d, t);
      const g = this.sand.inside(q.x, q.z) || this.sand.far ? this.sand.heightAt(q.x, q.z) : 0;
      if (q.y > g + 0.5) break;
      t = Math.max(0, t - (g + 2 - q.y) / -d.y);
    }
    const tEnd = (o.y + 0.1) / -d.y;
    const step = this.sand.dx * 0.8;
    const p = new THREE.Vector3();
    let prevT = t;
    for (; t <= tEnd; t += step) {
      p.copy(o).addScaledVector(d, t);
      const g = this.sand.inside(p.x, p.z) || this.sand.far ? this.sand.heightAt(p.x, p.z) : 0;   // far: the preserve's ground beyond the box
      if (p.y <= g) {
        let a = prevT, b = t;
        for (let k = 0; k < 6; k++) {
          const m = (a + b) / 2; p.copy(o).addScaledVector(d, m);
          const gm = this.sand.inside(p.x, p.z) || this.sand.far ? this.sand.heightAt(p.x, p.z) : 0;
          if (p.y <= gm) b = m; else a = m;
        }
        p.copy(o).addScaledVector(d, b);
        return p;
      }
      prevT = t;
    }
    p.copy(o).addScaledVector(d, tEnd);
    return p;
  }

  screenOf(v) {
    const r = this.canvas.getBoundingClientRect();
    const s = v.clone().project(this.camera);
    return [r.left + (s.x + 1) / 2 * r.width, r.top + (1 - s.y) / 2 * r.height];
  }

  // the machine under a finger, if any: the nearest one whose shape is within a fingertip
  machineAt(px, py) {
    const ppu = this.hooks.pixelsPerUnit();
    let best = null, bestD = Infinity;
    for (const m of this.fleet) {
      const reach = Math.max(40, ppu * Math.min(1.3, (m.radius || 1.8) * 0.55));
      for (const p of m.hitPoints()) {
        const [sx, sy] = this.screenOf(p);
        const d = Math.hypot(sx - px, sy - py);
        if (d < reach && d < bestD) { bestD = d; best = m; }
      }
    }
    return best;
  }

  // the brush is a radius in world units (the slider); old saves and keys may still name a size (S, M, L, XL)
  setBrush(v) {
    if (typeof v === 'string' && BRUSHES[v]) { this.brushName = v; this.brushVal = BRUSHES[v]; return; }
    const r = +v; if (r > 0) { this.brushVal = Math.max(0.25, Math.min(1.6, r)); this.brushName = this.brushVal; }
  }
  get brushR() { return this.brushVal || BRUSHES[this.brushName] || 0.8; }
  get tool() { return typeof this.sel === 'string' ? this.sel : null; }
  get machine() { return typeof this.sel === 'string' ? null : this.sel; }

  setSelection(s) {
    if (this.machine && s !== this.sel) this.marker.cancel();
    this.sel = s;
    this.workHint = null; this.craneHint = null;
    this.updateCursor(null);
  }

  setCursor(c) { if (c !== this.cursor) { this.cursor = c; this.canvas.style.cursor = c; } }
  updateCursor(overMachine) {
    if (overMachine) return this.setCursor(cursorFor('pick'));
    if (this.asleep) return this.setCursor('default');
    // a machine shows its job: the one lit on its job ring (jobring.js, set as this.jobs by main) or its own
    const m = this.machine;
    // a machine that only works some ground: over ground it can't work, a "no" sign instead of its job
    if (m && this.workHint === false && typeof m.canWorkAt === 'function') return this.setCursor(cursorFor('no'));
    // the tower crane: its picture over something the hook can pick up, a "no" sign where the hook can't reach
    if (m && this.craneHint) return this.setCursor(cursorFor(this.craneHint === 'hook' ? 'crane' : 'no'));
    this.setCursor(m ? cursorFor(this.jobs ? this.jobs.cursorId(m) : machineCursorId(m.action)) : cursorFor(this.tool));
  }
  // the selected machine's order for a tap: a move, it just drives there (no digging, dumping or other job). Only a
  // painted patch gives it a job (areaOrder: the one lit on its job ring, or its own job without a ring).
  tapOrder(m, w) { if (this.dropLit(m)) return this.jobs.tap(m, w); return m.goTo ? m.goTo(w) : m.command(w); }
  // the Drop spot flag is lit on its ring (jobring.js): the next tap plants the team's unload flag there, near or far
  dropLit(m) { return !!(m && this.jobs && this.jobs.job && this.jobs.job(m) === 'drop'); }
  // a machine that can only work some ground (the feller buncher: trees and logs; the rock breaker: rock) judges each
  // painted cell as the brush goes over it (region.js judge, paint.js shows the cells it can't work in grey)
  judgeFor(m) {
    if (!m || typeof m.canWorkAt !== 'function' || this.dropLit(m)) return null;
    const job = this.jobs && this.jobs.job ? this.jobs.job(m) : undefined;   // the job lit on its ring (feller: Cut or Stack)
    return (x, z) => m.canWorkAt(x, z, job);
  }
  // no, not there: a soft low knock and a little shake of the machine (it has nothing to work in that patch)
  nope(m) {
    if (this.audio && this.audio.bonk) this.audio.bonk(0.35, 0.55);
    if (m) m.shake = Math.max(m.shake || 0, 0.35);
    this.hooks.wake();
  }
  areaOrder(m, reg) {
    if (this.jobs) return this.jobs.area(m, reg);
    if (!m.workArea(reg)) return false;
    if (m.area !== reg) this.marker.paint.forget(reg);   // joined an area it is already working: that one shows it
    return true;
  }

  // mouse only: the hard-hat pick icon over a machine, the tool's own picture everywhere else, and a ring showing the tool size
  // With a machine picked that only works some ground (canWorkAt: the feller buncher, the rock breaker), the ring
  // shows the brush under the mouse, green where it can work and red where it can't (workHint, main.js draws it), and
  // the cursor turns to a "no" sign over ground it can't work.
  hoverAt(e) {
    if (e.pointerType !== 'mouse') return;
    const over = !this.asleep && this.machineAt(e.clientX, e.clientY);
    const w = over || this.asleep ? null : this.worldAt(e.clientX, e.clientY);
    const m = this.machine, judge = !over && w && this.onMap(w) && this.judgeFor(m);
    this.hover = w && (this.sand.inside(w.x, w.z) || judge) ? w : null;
    this.workHint = judge ? !!judge(w.x, w.z) : null;   // null: no hint (a hand tool, or a machine that works anywhere)
    this.craneHint = !over && w && m && typeof m.hookHint === 'function' ? m.hookHint(w.x, w.z) : null;
    this.updateCursor(over);
    if (this.hover && this.carry > 0 && this.ptrs.size === 0) this.carryAt = this.hover.clone();
  }

  // ---------- events ----------
  down(e) {
    e.preventDefault();
    if (this.hooks.panelOpen()) return;
    this.hooks.touched();
    const r = this.canvas.getBoundingClientRect();
    if (e.pointerType === 'touch' && (e.width > PALM_PX || e.height > PALM_PX)) return;   // a palm resting on the glass
    if (e.pointerType === 'touch' && e.clientY > r.bottom - EDGE_PX) return;              // iPad home-bar area
    // the grown-up corner combo: once it has started, its taps do nothing else
    if (this.ptrs.size === 0 && this.cornerCombo(e.clientX - r.left, e.clientY - r.top, r.width, r.height)) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    const p = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false,
      machine: null, mode: null, last: null, cur: null, scooped: false, hadLoad: this.carry > 0, blade: 0 };
    this.ptrs.set(e.pointerId, p);
    // a second finger: pinch to zoom and drag to look around. Whatever the first finger was doing stops.
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      for (const q of [a, b]) { if (q.mode === 'machine') this.marker.cancel(); q.mode = 'pan2'; }
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      this.checkCornerHold();
      return;
    }
    if (this.ptrs.size > 2) return;
    // the mouse's right or middle button looks around
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) { p.mode = 'pan'; return; }
    if (this.asleep) return;
    if (this.hooks.place && this.hooks.place.placing) { p.mode = 'place'; p.grab = this.hooks.place.grab(p.x, p.y); return; }   // a quick-build plan waiting to be placed (buildjob.js)
    p.machine = this.machineAt(p.x, p.y);
    if (p.machine) return;
    const w = this.worldAt(p.x, p.y);
    p.cur = w && this.sand.inside(w.x, w.z, 0.05) ? w : null;
    if (this.machine) { p.mode = 'machine'; return; }
    p.mode = this.tool;
    if (!p.cur) return;
    p.last = p.cur.clone();
    if (p.mode === 'shovel' && this.carry <= 0) { this.scoop(p.cur); p.scooped = true; }
    if (p.mode === 'push') p.blade = Math.max(0, this.sand.heightAt(p.cur.x, p.cur.z) - this.brushR * 0.3);
    if (p.mode === 'water') this.pourWater(p.cur, 0.05, true);
    this.checkCornerHold();
  }

  move(e) {
    this.hoverAt(e);
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const px = p.x, py = p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (!p.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > TAP_PX) { p.moved = true; this.checkCornerHold(); }
    if (p.mode === 'pan2') {
      if (this.pinch && !this.holdTimer && this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (d > 20 && Math.abs(d / this.pinch.d - 1) > 0.02) { this.hooks.zoomBy(this.pinch.d / d); this.pinch.d = d; }
        this.hooks.panBy(mx - this.pinch.mx, my - this.pinch.my);
        this.pinch.mx = mx; this.pinch.my = my;
      }
      return;
    }
    if (p.mode === 'pan') { this.hooks.panBy(p.x - px, p.y - py); return; }
    if (p.mode === 'place') { if (p.grab) this.hooks.place.dragTo(p.x, p.y); else if (p.moved && this.ptrs.size === 1) this.hooks.panBy(p.x - px, p.y - py); this.hooks.wake(); return; }
    if (!p.moved || p.machine || this.asleep || this.ptrs.size > 1 || !p.mode) return;
    const w = this.worldAt(p.x, p.y);
    const inWin = !!w && this.sand.inside(w.x, w.z, 0.05);
    p.cur = inWin ? w : null;
    // a machine's paint may go anywhere on the ground (the preserve: beyond the sim window too, see onMap)
    if (!inWin && !(p.mode === 'machine' && this.onMap(w))) return;
    if (p.mode === 'machine') {
      // the tower crane paints nothing: a drag is its job where the finger lifts (machineUp)
      if (this.machine && this.machine.kind === 'crane') return;
      // paint the work patch: a fat stroke of orange marking paint, about as wide as the machine works
      const P = this.marker.paint;
      if (!P.painting) {
        const w0 = this.worldAt(p.x0, p.y0);
        P.begin(this.onMap(w0) ? w0 : w, this.paintR(), this.judgeFor(this.machine));
        this.audio.tock();
      }
      if (P.to(w)) this.fingerLevel = Math.min(1, this.fingerLevel + 0.15);
      return;
    }
    if (!p.last) { p.last = w.clone(); if (p.mode === 'push') p.blade = Math.max(0, this.sand.heightAt(w.x, w.z) - this.brushR * 0.3); return; }
    const d = Math.hypot(w.x - p.last.x, w.z - p.last.z);
    if (d < this.sand.dx * 0.8) return;
    if (p.mode === 'shovel') this.shovelDrag(p, w);
    else if (p.mode === 'push') this.pushDrag(p, w);
    else if (p.mode === 'bucket') this.bucketDrag(w, d);
    else if (p.mode === 'water') this.pourWater(w, d * 0.35, false);
    p.last = w.clone();
  }

  up(e) {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    this.clearHold();
    if (!p) return;
    e.preventDefault();
    if (this.ptrs.size < 2) this.pinch = null;
    if (p.mode === 'pan' || p.mode === 'pan2') return;
    const quick = performance.now() - p.t0 < TAP_MS && !p.moved;
    if (p.mode === 'place') { this.hooks.place.letGo(p.x, p.y, !p.moved); this.hooks.wake(); return; }
    if (this.asleep) { if (quick && this.ptrs.size === 0) this.sleepyTap(); return; }
    if (p.machine) { if (!p.moved) this.tapMachine(p.machine); return; }
    // toys hop, crabs hide, the gull flies off and the worker waves when tapped
    // (not with the crane picked: then a tap on a toy, rock or stick is for the hook)
    const craneTap = p.mode === 'machine' && this.machine && this.machine.kind === 'crane';
    const poked = quick && p.cur && this.hooks.poke && !craneTap ? this.hooks.poke(p.cur) : false;
    if (p.mode === 'machine') { this.machineUp(p, quick); return; }
    if (p.mode === 'shovel') {
      // a tap that just filled the shovel keeps the load; anything else puts it down where the finger lifts
      if (quick && p.scooped) { if (p.cur) this.carryAt = p.cur.clone(); return; }
      if (p.cur && this.carry > 0) this.dump(p.cur);
      return;
    }
    if (p.mode === 'bucket' && quick && p.cur) {
      if (poked) return;
      // on wet sand the bucket turns out a sandcastle; dry sand just slumps into a heap
      if (this.hooks.stamp && this.hooks.stamp(p.cur, this.brushR)) { this.hooks.wake(); return; }
      this.tower(p.cur); return;
    }
    if (quick && !p.cur) this.tapScenery(p.x, p.y);
  }

  cancel(e) {
    const p = this.ptrs.get(e.pointerId);
    if (p && p.mode === 'machine') this.marker.cancel();
    this.ptrs.delete(e.pointerId); this.clearHold();
    if (this.ptrs.size < 2) this.pinch = null;
  }

  sleepyTap() {
    const now = performance.now();
    if (now - this.lastSleepy > 700) { this.lastSleepy = now; this.audio.sleepy(); }
  }

  tapMachine(m) {
    if (this.sel !== m) {
      const awake = m.isAwake();
      this.hooks.select(m);
      if (awake && m.honk) m.honk();   // picking a machine that is already running gets a little toot
    } else m.tapOnMachine();
    this.hooks.wake();
  }

  tapScenery(px, py) {
    const w = this.worldAt(px, py);
    if (!w) return;
    const cone = this.scenery.coneAt && this.scenery.coneAt(w, 0.7);
    if (cone) { cone.wob = 1; this.audio.tock(); this.hooks.wake(); }
  }

  // ---------- machines ----------
  // paint brush radius: about the machine's working width, a bit fatter when zoomed far out so a finger still covers ground
  paintR() {
    // the brush slider scales it too: the middle of the slider is the machine's own width
    const m = this.machine, base = ((m && PAINT_R[m.kind]) || 1.1) * Math.max(0.55, Math.min(1.9, this.brushR / 0.8));
    const ppu = this.hooks.pixelsPerUnit ? this.hooks.pixelsPerUnit() : 0;
    return ppu > 0 ? Math.max(base, Math.min(base * 2.2, 26 / ppu)) : base;
  }
  machineUp(p, quick) {
    const m = this.machine;
    if (!m) return;
    const P = this.marker.paint;
    const s = P.painting ? P.end() : null;
    if (s) {
      // a real stroke: the painted patch is handed to the machine, which works exactly those cells
      // (areaOrder keeps the paint on show while it is worked, or lets it fade)
      if (s.len >= Math.max(0.9, s.r * 1.1)) {
        // only the cells it can work are kept (the grey ones fade); none at all: no job, the paint fades
        if (s.region.judge) {
          const no = s.region.splitBad();
          if (no) P.drop(no);
          if (!s.region.count) { this.nope(m); return; }
        }
        // the preserve: paint far from the machine (or beyond the window) sends it driving there first, and the
        // painted patch becomes its job when it arrives
        const go = () => this.areaOrder(m, s.region);
        if ((!this.dropLit(m) && this.hooks.areaTrip && this.hooks.areaTrip(m, s.region, go)) || go()) { this.audio.tock(); this.hooks.commanded(m); return; }
        P.drop(s.region);
        this.nope(m);   // a patch it could not take: no job, and no drive either
        return;
      }
      P.drop(s.region);
      // a tiny stroke (a wobbly tap): a move to where the finger lifted
      const e = s.pts[s.pts.length - 1], w = new THREE.Vector3(e.x, this.sand.heightAt(e.x, e.z), e.z);
      this.particles.tapPuff(w);
      if (this.tapOrder(m, w)) this.hooks.commanded(m);
      return;
    }
    // the tower crane paints nothing: its brush stroke is a drag, and the drag is its job where the finger lifts
    // (hook what lies there, or set down what it holds); a plain tap only swings the hook over
    if (m.kind === 'crane' && p.moved && p.cur) {
      this.particles.tapPuff(p.cur);
      if (m.command(p.cur)) { this.audio.tock(); this.hooks.commanded(m); }
      return;
    }
    if (!p.cur) {
      // the Nature Preserve: a tap beyond the sim window (or on the whole map) sends the machine on a long drive there
      if (quick && this.hooks.trip && !this.dropLit(m)) {
        const w = this.worldAt(p.x, p.y);
        if (w && this.hooks.trip(m, w)) { this.particles.tapPuff(w); this.audio.tock(); this.hooks.commanded(m); return; }
      }
      if (quick) this.tapScenery(p.x, p.y);
      return;
    }
    this.particles.tapPuff(p.cur);
    if (this.hooks.trip && !this.dropLit(m) && this.hooks.trip(m, p.cur)) { this.audio.tock(); this.hooks.commanded(m); return; }   // far from it: a long drive
    if (this.tapOrder(m, p.cur)) this.hooks.commanded(m);
  }

  // ---------- hand tools ----------
  get dx2() { return this.sand.dx * this.sand.dx; }
  capacity() { return Math.PI * this.brushR * this.brushR * 0.45 / this.dx2; }

  scoop(w) {
    const r = this.brushR, mo = { v: 0 };
    const room = this.capacity() - this.carry;
    if (room <= 0) return 0;
    const ground = this.sand.heightAt(w.x, w.z);
    const got = this.sand.cutBelow(w.x, w.z, r, Math.max(0, ground - r * 0.45), room, mo);
    if (got > 0) {
      // a quarter of the bite flies off the shovel as big grains that land around the hole
      const fly = got * 0.25, keep = got - fly;
      this.carryMoist = (this.carryMoist * this.carry + mo.v * keep) / (this.carry + keep);
      this.carryKind(mo.mat, keep);
      this.carry += keep;
      this.carryAt = w.clone();
      this.particles.spill({ x: w.x, y: ground + 0.1, z: w.z }, fly, mo.v, 10 + Math.round(r * 8), 1.6 + r, 3.2, 0, 0, mo.mat);
      this.particles.spray({ x: w.x, y: ground, z: w.z }, 3 + Math.round(r * 2), mo.mat);
      if (mo.v < 0.5) this.particles.dust({ x: w.x, y: ground, z: w.z }, 1);
      this.scrapeLevel = 1;
      this.chunk(0.07);
    } else this.particles.tapPuff(w);
    this.hooks.wake();
    return got;
  }

  shovelDrag(p, w) {
    // keep digging until the shovel is full, then just carry the load along
    if (!p.hadLoad && this.carry < this.capacity() * 0.97) {
      const r = this.brushR, mo = { v: 0 };
      const ground = this.sand.heightAt(w.x, w.z);
      const got = this.sand.cutBelow(w.x, w.z, r * 0.8, Math.max(0, ground - r * 0.3), this.capacity() - this.carry, mo);
      if (got > 0) {
        // dragging the shovel throws a little of the sand up beside the furrow
        const fly = Math.random() < 0.5 ? got * 0.15 : 0, keep = got - fly;
        this.carryMoist = (this.carryMoist * this.carry + mo.v * keep) / (this.carry + keep);
        this.carryKind(mo.mat, keep);
        this.carry += keep;
        this.scrapeLevel = Math.min(1, this.scrapeLevel + 0.4);
        if (fly > 0) this.particles.spill({ x: w.x, y: ground + 0.08, z: w.z }, fly, mo.v, 3, 1.4, 2.6, 0, 0, mo.mat);
      }
    }
    this.carryAt = w.clone();
    this.hooks.wake();
  }

  dump(w) {
    if (this.carry <= 0) return;
    const r = this.brushR;
    const g = this.sand.heightAt(w.x, w.z);
    // most lands at once; the rest pours down as a stream of grains that piles on top
    const fall = this.carry * 0.4, k = this.carryMat;
    this.sand.addMound(w.x, w.z, r * 0.95, this.carry - fall, this.carryMoist, k);
    this.particles.drop({ x: w.x, y: g + 0.7, z: w.z }, fall, this.carryMoist, 16 + Math.round(r * 10), r * 0.9, k);
    this.particles.pour({ x: w.x, y: g + 0.6, z: w.z }, g, 4 + Math.round(r * 3), this.carryMoist, k);
    if (this.carryMoist < 0.5 && k !== 2) this.particles.dust({ x: w.x, y: g, z: w.z }, 2);
    this.carry = 0; this.carryAt = null; this.carryK.fill(0);
    this.pourLevel = 1;
    this.chunk(0.1);
    this.hooks.wake();
  }

  // a blade: everything above the blade height moves forward into a pile that rolls along in front
  pushDrag(p, w) {
    const r = this.brushR, s = this.sand;
    const a = p.last, len = Math.hypot(w.x - a.x, w.z - a.z);
    const dirx = (w.x - a.x) / len, dirz = (w.z - a.z) / len;
    const steps = Math.max(1, Math.ceil(len / (s.dx * 1.2)));
    const mo = { v: 0 };
    let moved = 0, kind = 0;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, x = a.x + (w.x - a.x) * t, z = a.z + (w.z - a.z) * t;
      if (!s.inside(x, z)) continue;
      const g = s.heightAt(x, z);
      // the blade follows the ground down at once, and climbs only slowly (so it rides up a slope, not over its own pile)
      p.blade = Math.min(p.blade + (len / steps) * 0.12, Math.max(0, g - r * 0.25));
      const got = s.cutBelow(x, z, r, p.blade, 1e9, mo);
      if (got <= 0) continue;
      moved += got; kind = mo.mat;
      const fx = x + dirx * r * 1.15, fz = z + dirz * r * 1.15;
      if (s.inside(fx, fz)) s.addMound(fx, fz, r * 0.85, got, mo.v, kind);
      else s.addMound(x, z, r * 0.85, got, mo.v, kind);   // at the wall the sand piles up against it
    }
    if (moved > 0) {
      this.scrapeLevel = Math.min(1, this.scrapeLevel + Math.min(0.6, moved * 0.01));
      if (Math.random() < 0.6) {
        // grains tumble off the top of the pile in front of the blade
        const fx = w.x + dirx * r * 1.2, fz = w.z + dirz * r * 1.2, gy = s.inside(fx, fz) ? s.heightAt(fx, fz) : 0;
        const side = (Math.random() - 0.5) * r * 1.4;
        for (let q = 0; q < 2; q++) this.particles.grains.roll(fx - dirz * side + (Math.random() - 0.5) * 0.3, fz + dirx * side + (Math.random() - 0.5) * 0.3, dirx * 1.4, dirz * 1.4, mo.v, kind);
        this.particles.grains.fling(fx, gy + 0.1, fz, 0, mo.v, 2, 1.2, 2, dirx, dirz, kind);
        if (mo.v < 0.45 && kind !== 2) this.particles.dust({ x: fx, y: gy, z: fz }, 1);
      }
    }
    this.hooks.wake();
  }

  // count what went onto the shovel by kind; the load is whatever most of it is
  carryKind(k, vol) {
    const t = this.carryK;
    if (this.carry <= 0) { t.fill(0); this.carryMat = k; }
    t[k] += vol;
    if (t[k] > t[this.carryMat]) this.carryMat = k;
  }

  pourSand(w, vol) {
    const r = this.brushR, g = this.sand.heightAt(w.x, w.z), k = this.bucketMat;
    // more than half of it pours down as grains and piles up where they land
    const fall = vol * 0.6;
    this.sand.addMound(w.x, w.z, r * 0.85, vol - fall, 0.25, k);
    this.particles.drop({ x: w.x, y: g + 1.0, z: w.z }, fall, 0.25, 3 + Math.round(r * 3), r * 0.8, k);
    if (Math.random() < 0.4) this.particles.pour({ x: w.x, y: g + 0.9, z: w.z }, g, 2, 0.25, k);
    this.pourLevel = Math.min(1, this.pourLevel + 0.3);
    this.hooks.wake();
  }

  bucketDrag(w, d) { this.pourSand(w, 0.5 * this.brushR * this.brushR * d / this.dx2); }

  tower(w) {
    // a bucket of damp sand turned upside down: a steep little tower that slumps a bit
    const r = this.brushR * 0.8, v = Math.PI * r * r * r * 1.4 / this.dx2, k = this.bucketMat;
    this.sand.addMound(w.x, w.z, r, v * 0.5, 0.85, k);
    this.sand.addMound(w.x, w.z, r * 0.7, v * 0.3, 0.85, k);
    this.sand.addMound(w.x, w.z, r * 0.45, v * 0.2, 0.85, k);
    const g = this.sand.heightAt(w.x, w.z);
    this.particles.trickle({ x: w.x, y: g, z: w.z }, 5, k);
    this.chunk(0.12);
    this.hooks.wake();
  }

  pourWater(w, amount, splash) {
    const r = this.brushR;
    this.sand.addWater(w.x + (Math.random() - 0.5) * r * 0.3, w.z + (Math.random() - 0.5) * r * 0.3, Math.max(0.2, r * 0.55), amount * (r / 0.8) * (r / 0.8) * 10);
    const g = this.sand.surfaceAt ? this.sand.surfaceAt(w.x, w.z) : this.sand.heightAt(w.x, w.z);
    if (splash || Math.random() < 0.6) {
      this.particles.water({ x: w.x, y: g + 1.1, z: w.z }, { x: 0, y: -1.5, z: 0 }, 2);
      this.particles.splash({ x: w.x, y: g, z: w.z }, splash ? 6 : 2);
    }
    this.waterLevel = 1;
    this.hooks.wake();
  }

  // a short soft "chff" of sand
  chunk(v) {
    const a = this.audio;
    if (!a.ready) return;
    a.burst(a.ctx.currentTime, 0.16, 'bandpass', 700 + Math.random() * 300, v, 1.1, 0);
  }

  // ---------- the shovel's load ----------
  makeLoad() {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k);
      const n = 1 + 0.08 * Math.sin(pos.getX(k) * 7.1 + pos.getZ(k) * 5.3);
      pos.setXYZ(k, pos.getX(k) * n, (y < 0 ? y * 0.35 : y * 0.75) * n, pos.getZ(k) * n);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshToonMaterial({ color: SAND_COLOR.clone() });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.visible = false;
    return mesh;
  }

  updateLoad(time) {
    const m = this.load;
    if (this.carry <= 0 || !this.carryAt || this.asleep) { const was = m.visible; m.visible = false; return was; }
    const size = Math.cbrt(this.carry * this.dx2) * 0.62;
    const a = this.carryAt, g = this.sand.inside(a.x, a.z) ? this.sand.heightAt(a.x, a.z) : 0;
    m.visible = true;
    m.scale.setScalar(size);
    m.position.set(a.x, g + 0.35 + size * 0.5 + Math.sin(time * 2.2) * 0.04, a.z);
    const lc = LOAD_COLOR[this.carryMat] || LOAD_COLOR[0];
    m.material.color.copy(lc[0]).lerp(lc[1], Math.min(1, this.carryMoist * 1.3));
    return true;
  }

  // ---------- grown-up corner ----------
  checkCornerHold() {
    const r = this.canvas.getBoundingClientRect();
    const inCorner = [...this.ptrs.values()].filter((p) => !p.moved && p.x - r.left < CORNER_PX && p.y - r.top < CORNER_PX);
    if (inCorner.length >= 2 && !this.holdTimer) {
      this.holdTimer = setTimeout(() => { this.holdTimer = null; this.ptrs.clear(); this.hooks.openParent(); }, HOLD_MS);
    } else if (inCorner.length < 2) this.clearHold();
  }

  // Taps on the top corners, right, left, right, left, start a new day. The first tap still acts as a normal tap
  // (so a child's corner tap is never eaten); the rest are swallowed while the combo is under way.
  cornerCombo(x, y, w, h) {
    const c = this.combo, now = performance.now();
    const Z = Math.max(70, Math.min(120, 0.2 * Math.min(w, h || w)));   // corner squares: smaller on a phone
    const side = y < Z ? (x < Z ? 'L' : x > w - Z ? 'R' : null) : null;
    if (c.step > 0 && now - c.t > COMBO_GAP) c.step = 0;
    if (!side) { c.step = 0; return false; }
    if (side !== COMBO[c.step]) { c.step = side === COMBO[0] ? 1 : 0; c.t = now; return false; }
    const underway = c.step > 0;
    c.step++; c.t = now;
    if (c.step === COMBO.length) { c.step = 0; this.hooks.newDay(); return true; }
    return underway;
  }

  clearHold() { if (this.holdTimer) { clearTimeout(this.holdTimer); this.holdTimer = null; } }

  update(dt, time) {
    let busy = false;
    // holding still with the bucket keeps pouring; holding the watering can keeps the water running
    if (this.ptrs.size === 1 && !this.asleep) {
      const p = this.ptrs.values().next().value;
      const held = performance.now() - p.t0;
      if (p.cur && p.mode === 'water') { this.pourWater(p.cur, dt * 0.9, false); busy = true; }
      if (p.cur && p.mode === 'bucket' && held > TAP_MS && (!p.moved || this.pourLevel < 0.5)) {
        this.pourSand(p.cur, Math.PI * this.brushR * this.brushR * 0.35 * dt / this.dx2); busy = true;
      }
    }
    // looking around with the keyboard
    if (this.keys.size) {
      const k = this.keys, sp = 600 * dt;
      const x = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
      const y = (k.has('ArrowDown') || k.has('s') ? 1 : 0) - (k.has('ArrowUp') || k.has('w') ? 1 : 0);
      if (x || y) { this.hooks.panBy(-x * sp, -y * sp); busy = true; }
    }
    busy = this.updateLoad(time) || busy;
    this.audio.setFinger(this.fingerLevel);
    if (this.audio.setScrape) this.audio.setScrape(this.scrapeLevel);
    if (this.audio.setPour) this.audio.setPour(this.pourLevel);
    if (this.audio.setHose) this.audio.setHose(this.waterLevel);
    this.fingerLevel = Math.max(0, this.fingerLevel - dt * 3);
    this.scrapeLevel = Math.max(0, this.scrapeLevel - dt * 3);
    this.pourLevel = Math.max(0, this.pourLevel - dt * 2.5);
    this.waterLevel = Math.max(0, this.waterLevel - dt * 2);
    return busy || this.ptrs.size > 0 || this.fingerLevel > 0 || this.scrapeLevel > 0 || this.pourLevel > 0 || this.waterLevel > 0;
  }
}
