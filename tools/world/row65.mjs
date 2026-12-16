// Row 65: the first touch after dragging the view to a new part of the preserve did nothing until Eddie waited. The
// hand tools work only on the sim window's ground, and the window was elsewhere: with a machine at work, behind a
// fast drag, or smaller than the zoomed-out screen. This drags the view (input's panBy hook, as a finger does) at a
// few zooms, with the fleet idle and with a machine at work, then touches the screen at five spots one after the
// other the way input.js (Lane U's queue) will: preserve.reach() at the touch, then wait for preserve.ready(). It
// counts the frames each touch waits and times the touch's frame.
// node tools/world/harness.mjs tools/world/row65.mjs [seed]
import { boot } from './boot.mjs';
const seed = process.argv[2] || '7';
const { X, frame, run } = await boot(`?preserve=1&skip=1&seed=${seed}`);
const P = X.preserve, s = X.sand, W = P.win, inp = X.input, cam = X.cam;
X.weather.set('clear', true); X.weather.left = 1e9;
const pan = inp.hooks.panBy, hr = () => Number(process.hrtime.bigint()) / 1e6;
const has = typeof P.reach === 'function';
const SPOTS = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.2], [0.2, 0.85], [0.85, 0.85]];
// one touch: what input.js does with it (reach, then hold it until ready); the frames it waited and its frame's ms
const touch = (px, py) => {
  const w = inp.worldAt(1024 * px, 768 * py);
  if (!w || !inp.onMap(w)) return null;
  const t0 = hr();
  let ok = has ? P.reach(w.x, w.z) : s.inside(w.x, w.z, 0.05);
  const ms = hr() - t0;
  let wait = 0;
  while (!ok && wait < 240) { frame(); wait++; ok = has ? P.ready(w.x, w.z) : s.inside(w.x, w.z, 0.05); }
  return { wait, ms };
};
const drag = (dir, dist) => { const fr = 30; for (let k = 0; k < fr; k++) { pan(-dir[0] * dist * cam.ppu / fr, -dir[1] * dist * cam.ppu / fr); frame(); } cam.vel.set(0, 0, 0); };
const home = (span) => {
  cam.view = 'close'; cam.follow = null; inp.hooks.zoomBy(span / cam.span);
  cam.target.set(0, 3, 0); P.pin = null;
  for (let k = 0; k < 400 && (Math.abs(W.midX) > 0.1 || Math.abs(W.midZ) > 0.1 || W.busy); k++) frame();
};
let worstNear = 0, worstFar = 0, worstMs = 0, lines = [];
for (const span of [16, 30, 44, 70]) for (const dir of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
  home(span); drag(dir, 40);
  const waits = [];
  for (const [a, b] of SPOTS) { const r = touch(a, b); if (!r) continue; waits.push(r.wait); worstMs = Math.max(worstMs, r.ms); if (span <= 30) worstNear = Math.max(worstNear, r.wait); else worstFar = Math.max(worstFar, r.wait); }
  lines.push(`span ${span} drag ${dir.join(',')}: waits ${waits.join(' ')} frames`);
}
// a machine at work in the yard, and the view dragged away from it (the window used to stay with the machine)
home(16);
const { Region } = await import('./src/region.js');
const m = X.fleet.find((q) => q.kind === 'excavator' || q.kind === 'dozer') || X.fleet[0];
const p0 = m.root.position, reg = new Region(s.size);
reg.line(p0.x - 4, p0.z - 4, p0.x + 4, p0.z + 4, 1.2, 0.3);
reg.stroke = { x: p0.x - 4, z: p0.z - 4, base: s.heightAt(p0.x - 4, p0.z - 4), dx: Math.SQRT1_2, dz: Math.SQRT1_2 };
X.select(m);
if (!inp.areaOrder(m, reg) && m.command) m.command(new p0.constructor(p0.x + 8, 0, p0.z + 8));
run(1);
const busy = !['ready', 'asleep', 'sleeping'].includes(m.state);
drag([1, 0], 45); run(0.5);
const rb = touch(0.5, 0.5), rb2 = touch(0.3, 0.6);
lines.push(`machine at work (${m.kind}, ${m.state}), view dragged 45 away: waits ${rb ? rb.wait : '-'} ${rb2 ? rb2.wait : '-'} frames`);
// drag back: the window goes back with the view, and the machine carries on
drag([-1, 0], 45); run(1.5);
const back = Math.abs(W.midX - p0.x) < 34 && Math.abs(W.midZ - p0.z) < 34;
lines.push(`view back on the machine: window ${back ? 'came back' : 'stayed away'}, pin ${P.pin ? 'still held' : 'let go'}`);
for (const l of lines) console.log(l);
const ok = has && worstNear === 0 && worstFar <= 20 && busy && rb && rb.wait === 0 && rb2 && rb2.wait === 0 && back && !P.pin;
console.log(`${ok ? 'OK' : 'NOT OK'} row65 a touch right after a drag acts: worst wait ${worstNear} frames zoomed in, ${worstFar} zoomed far out, touch frame up to ${worstMs.toFixed(0)} ms`);
