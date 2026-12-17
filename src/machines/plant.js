// Planted (Eddie, Dec 17: the truck shook and rode up while it dumped, "too dramatic and looks wrong"). A machine that
// stands still and works in one spot (a dump truck tipping its bed) stands on the ground it stopped on: sand it piles
// against its own tyres or under its bumper does not lift it, the way a real truck's heap just banks up against the
// tyres. Ground that falls away from under it still lets it down. Ends by itself as soon as the machine moves.
//   plant(m, on)               start or stop standing planted
//   plantStep(m, dt)           each frame: a machine whose HEFT says plants stands planted once it has stood still a moment
//   plantedHeight(m, x, z, h)  the ground height h at x,z as the planted machine feels it (machine.js: ride and wheels)
export function plant(m, on) { m.plantMap = on ? new Map() : null; }
export function plantedHeight(m, x, z, h) {
  const P = m.plantMap;
  if (!P) return h;
  if (m.v || P.size > 400) { m.plantMap = null; return h; }
  const k = Math.round(x * 20) * 100003 + Math.round(z * 20), was = P.get(k);
  if (was === undefined || h < was) { P.set(k, h); return h; }
  return was;
}
const STILL = 0.4;   // seconds standing still before it is planted
export function plantStep(m, dt) {
  if (!m.heftSpec || !m.heftSpec.plants) return;
  m.stillT = m.v ? 0 : (m.stillT || 0) + dt;
  if (m.stillT >= STILL && !m.plantMap) plant(m, true);
}
