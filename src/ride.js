// How a machine sits on the sand and rides over it: a soft suspension, so a machine tips up a dune, noses down into a
// hole, rocks side to side over a ridge and settles with a little bounce, instead of sliding over the bumps.
//
//   const ride = new Ride(halfLength, halfWidth, { samples, freq, damp })
//   ride.aim(groundFn, x, z, heading)   where the body wants to be: resting on the highest points under its feet
//   ride.snap()                         jump straight there (spawning, waking)
//   ride.step(dt)                       spring toward the aim; returns true while still moving
//   ride.y, ride.pitch, ride.roll       the body's height above y = 0 and its tilt (radians)
//
// The aim is a plane fitted through samples along both sides (tracks or wheels), lifted so the body rests on the
// highest of them, the way a track bridges a small dip but tips over a crest. Pitch follows the same sign as the old
// placeOnGround: front higher -> negative rotation.x.

export class Ride {
  constructor(halfL, halfW, { samples = 5, freq = 2.4, damp = 0.38 } = {}) {
    this.halfL = halfL; this.halfW = halfW;
    this.ls = [];
    for (let i = 0; i < samples; i++) this.ls.push(samples === 1 ? 0 : -halfL + (2 * halfL * i) / (samples - 1));
    let sl = 0; for (const l of this.ls) sl += l * l;
    this.sumL2 = Math.max(1e-6, sl * 2);
    this.sumW2 = halfW * halfW * 2 * samples;
    this.w = 2 * Math.PI * freq; this.z = damp;
    this.y = 0; this.vy = 0; this.pitch = 0; this.vp = 0; this.roll = 0; this.vr = 0;
    this.ty = 0; this.tp = 0; this.tr = 0;
    this.g = new Float32Array(samples * 2);
  }

  aim(ground, x, z, heading) {
    const fx = Math.sin(heading), fz = Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading);
    const { ls, halfW, g } = this;
    let sum = 0, sl = 0, sw = 0, k = 0;
    for (const side of [halfW, -halfW]) for (const l of ls) {
      const v = ground(x + fx * l + rx * side, z + fz * l + rz * side);
      g[k++] = v; sum += v; sl += v * l; sw += v * side;
    }
    const a = sum / k, b = sl / this.sumL2, c = sw / this.sumW2;
    let lift = 0; k = 0;
    for (const side of [halfW, -halfW]) for (const l of ls) { lift = Math.max(lift, g[k++] - (a + b * l + c * side)); }
    this.ty = a + lift;
    this.tp = -Math.atan(b);
    this.tr = Math.atan(c);
  }

  snap() {
    this.y = this.ty; this.pitch = this.tp; this.roll = this.tr;
    this.vy = this.vp = this.vr = 0;
  }

  step(dt) {
    dt = Math.min(dt, 0.05);
    const n = Math.max(1, Math.ceil(dt * this.w / 0.35)), h = dt / n;
    const w2 = this.w * this.w, c = 2 * this.z * this.w;
    for (let i = 0; i < n; i++) {
      this.vy += (w2 * (this.ty - this.y) - c * this.vy) * h; this.y += this.vy * h;
      this.vp += (w2 * (this.tp - this.pitch) - c * this.vp) * h; this.pitch += this.vp * h;
      this.vr += (w2 * (this.tr - this.roll) - c * this.vr) * h; this.roll += this.vr * h;
    }
    // never sink into the sand by more than a whisker on the way down
    if (this.y < this.ty - 0.06) { this.y = this.ty - 0.06; if (this.vy < 0) this.vy *= -0.3; }
    return !this.settled();
  }

  settled() {
    return Math.abs(this.vy) < 2e-3 && Math.abs(this.vp) < 2e-3 && Math.abs(this.vr) < 2e-3 &&
      Math.abs(this.ty - this.y) < 2e-3 && Math.abs(this.tp - this.pitch) < 2e-3 && Math.abs(this.tr - this.roll) < 2e-3;
  }
}

// Driving through water: each wheel or track corner that is in water pushes a bow wave out to its side, throws up a
// few drops, and stirs a pinch of sand into the water (which the flow carries off and drops where it slows).
// x, z: machine centre; h: heading; hl, hw: half length and half width of the footprint; dist: distance moved (signed).
export function wade(sand, particles, x, z, h, hl, hw, dist) {
  if (!sand.waterOn && !sand.waterTotal) return false;
  const d = Math.abs(dist);
  if (d < 1e-4) return false;
  const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h), dir = dist > 0 ? 1 : -1;
  let wet = false;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = sx * hw, lz = sz * hl * 0.85;
    const px = x + fx * lz + rx * lx, pz = z + fz * lz + rz * lx;
    if (!sand.inside(px, pz, 0.3)) continue;
    const wd = sand.sample(sand.w, px, pz);
    if (wd < 0.008) continue;
    wet = true;
    // the leading corners shove water forward and out to their own side
    if (sz === dir) {
      const tx = px + fx * dir * 0.55 + rx * sx * 0.55, tz = pz + fz * dir * 0.55 + rz * sx * 0.55;
      sand.moveWater(px, pz, 0.3, tx, tz, Math.min(0.6, d * 4));
      if (particles && Math.random() < Math.min(1, d * 40 * Math.min(1, wd * 12))) {
        particles.splash({ x: px + fx * dir * 0.2, y: sand.heightAt(px, pz) + wd, z: pz + fz * dir * 0.2 }, 2 + ((wd * 30) | 0));
      }
    }
    sand.churn(px, pz, 0.28, d * 0.06 * Math.min(1, wd * 8));
  }
  return wet;
}

// A track's bottom run: how far it sags below the frame at SAG_N points from front (z = A) to back (z = -A), for the
// tracks at x = -tx and x = +tx. The rollers carry the frame, so the run only droops into hollows (up to 0.12) and
// never rises into the body. k: how far to move toward the new shape (1 = all the way). Returns true when it changed.
export const SAG_N = 5;
export function trackSag(m, sag, tx, A, k) {
  const root = m.root, sand = m.sand;
  root.updateMatrix();
  const e = root.matrix.elements;
  let change = 0;
  for (let t = 0; t < 2; t++) {
    const x = t ? tx : -tx;
    for (let i = 0; i < SAG_N; i++) {
      const z = A - (2 * A * i) / (SAG_N - 1);
      const wx = e[0] * x + e[8] * z + e[12], wy = e[1] * x + e[9] * z + e[13], wz = e[2] * x + e[10] * z + e[14];
      const g = sand.inside(wx, wz) ? sand.heightAt(wx, wz) : 0;
      const want = Math.min(0, Math.max(-0.12, g - wy));
      const nv = sag[t][i] + (want - sag[t][i]) * k;
      change = Math.max(change, Math.abs(nv - sag[t][i]));
      sag[t][i] = nv;
    }
  }
  return change > 0.002;
}
export function sagAt(sag, z, A) {
  const f = Math.min(1, Math.max(0, (A - z) / (2 * A))) * (SAG_N - 1), i = Math.min(SAG_N - 2, f | 0), u = f - i;
  return sag[i] + (sag[i + 1] - sag[i]) * u;
}
