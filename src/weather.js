// The weather over the site (Eddie: "lets add in an atmosphere layer. so far out zoom there are clouds sometimes and
// sometimes rain that you see puddles up water and sometimes sunny parts that dry it up. evaporation cycle!").
//
// A slow, calm cycle: clear, cloudy, a light shower, a sunny spell, each a minute or two, eased from one to the next
// over tens of seconds. Nothing scary for a toddler: no thunder, no dark storm, the shower is soft and the sky stays
// light.
//
//  clouds   a dozen soft clusters of puffs drifting high over the map, one draw call (instanced billboards). They show
//           only when zoomed far out and fade away as the camera comes in, so they never sit over the play. Each one
//           lays a soft moving shadow on the ground (a few lines added to the ground's own shader, skipped when clear).
//  rain     extras.js already has the shower itself (the falling streaks round the camera, the sand darkening, the
//           dimmer light, the rain sound, the rings on puddles); this file decides when it rains and drives it. On top
//           of that the rain now really adds water: what falls on soaked ground (or on clay and packed tracks, which
//           can't drink a shower as fast as it falls) runs off to the lowest spot of its patch of the map and gathers
//           there as a puddle, and puddles that are already there fill up a little.
//  sun      a sunny spell dries things out: wet sand dries several times faster (sand.dryMul, sim.js) and standing water
//           evaporates, so the puddles shrink and go (slower for a while just after a shower, while the air is still
//           damp). The sea and the preserve's river and lake hold their own level.
//
// The water is kept bounded: rain adds at most RAIN_CAP_D of depth over the whole window (net of what the sun has
// taken back, and slowly forgiven as it soaks away), a puddle stops filling at PUDDLE_MAX deep, and deep water (a moat,
// a lake) gets no rain at all, so the map can never flood. The puddles are filled at rest (level, nothing to flow), so
// the water sim stays asleep and the rain costs next to nothing.
//
// Cost: one band of 16 rows of the sim a frame while it rains or the sun is out (the same way the sand dries, see
// stepMoisture), nothing at all while it is just clear or cloudy. The clouds are one small draw call when shown.
//
// API: new Weather({ scene, sand, extras, daylight, terrain, preserve, zoom, drawing, playing })
//   update(dt) -> busy   set(state, now)  (test hook: 'clear' | 'cloudy' | 'rain' | 'sunny'; now: skip the easing)
//   .state  .cover (0..1 clouds)  .sun (0..1 sunny spell)  .rain (0..1, extras' shower level)  .stats
//   setMode(mode) -> bool   .mode   WEATHER_MODES (row 54, the grown-ups' weather pick; lane U shows it in the parent
//                           controls and keeps the pick): 'sunny' (the default: clear sky all day, no clouds, no rain),
//                           'random' (the day's own cycle of clear, cloudy, a shower and a sunny spell, as before),
//                           'cloudy' (clouds come and stay, no rain), 'rain' (showers with short cloudy breaks; the
//                           golden hour still stays dry). A change eases in over tens of seconds, never a jump.
import * as THREE from 'three';
import { BLOCK, GROUND, WATER_PACE } from './sim.js';
import { MAP_X0, MAP_X1, MAP_Z0, MAP_Z1 } from './chunks.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);

// the four kinds of weather: how cloudy, how sunny, whether it rains, how long it lasts (seconds of play), what may come
// next (with how likely). After a shower the sun usually comes out: the evaporation cycle.
const STATES = {
  clear:  { cover: 0,    sun: 0, rain: 0, dur: [80, 150], next: [['cloudy', 0.7], ['sunny', 0.3]] },
  cloudy: { cover: 0.7,  sun: 0, rain: 0, dur: [45, 80],  next: [['rain', 0.65], ['clear', 0.35]] },
  rain:   { cover: 1,    sun: 0, rain: 1, dur: [45, 70],  next: [['sunny', 0.65], ['cloudy', 0.35]] },
  sunny:  { cover: 0,    sun: 1, rain: 0, dur: [70, 120], next: [['clear', 0.7], ['cloudy', 0.3]] },
};
// row 54: the weather picks a grown-up can make (lane U's parent controls call setMode); 'sunny' is the default
export const WEATHER_MODES = ['sunny', 'random', 'cloudy', 'rain'];
const RAIN_BREAK = [25, 40];   // the 'rain' pick: a short cloudy break between showers
const FIRST = [60, 110];       // the first clear spell: the first shower comes a few minutes into play (like extras' did)
const NO_RAIN_END = 100;       // no shower starts this close to the end of the play time (the golden hour stays dry)
const COVER_EASE = 22;         // seconds for the clouds to gather or clear (roughly)
const SUN_EASE = 18;
const LIGHT_STEP = 0.08;       // how far the light moves between the redraws it asks for (about 1.5% of the sun's strength)
const CLOUDS_DRAW = true;      // zoomed out in play, drifting clouds keep the picture drawing (false: they drift only while
                               // something else is drawn, and stand still in a still picture, which saves battery)

// clouds
const NC = 12, PUFFS = 6;      // clusters, puffs a cluster (72 billboards, one draw call)
const SHADOW = 0.2;            // how much a cloud's shadow darkens the ground at most
const CLOUD_A = 0.62;          // the clouds' most opacity (always a little see-through, so nothing is hidden)

// water (depth units are the sim's: world units of water over a cell)
const RAIN_D = 0.0012;         // rain per second at a full shower
const RUNOFF = 0.6;            // of the rain on soaked ground, how much runs off (the rest soaks on down)
// ...and rain falling faster than the ground can drink runs off even before it is soaked (Hortonian run-off): clay and
// packed tracks shed most of a shower, so their ruts and dips fill first; sand, gravel and rock drink it all. SOAK_K:
// each kind's drinking rate (materials.js soak, paced as sim.js soaks), slowed on packed ground as sim.js does
const SOAK_K = Float32Array.from(GROUND, (g) => g.soak * WATER_PACE);
const PACK_K = 0.75 / 255;
// ruts, wheel prints and little dents: a cell lower than the ground on both sides of it (across a rut, or all round a
// print) catches the run-off of the ground round it, DENT_GAIN times the rain on it, and holds it as a little puddle up
// to DENT_MAX deep (never above its lower side), so the tracks a truck made shine with water after a shower
const DENT_EPS = 0.004, DENT_MAX = 0.03, DENT_GAIN = 4;
const HUMID_T = 45;            // seconds the air stays moist after a shower: puddles evaporate slower meanwhile...
const HUMID_EVAP = 0.6;        // ...at most this much slower, right as the rain stops
const EVAP_D = 0.0005;         // standing water evaporated per second in a full sunny spell
const DRY_SUN = 5;             // wet sand dries this many times faster again in a full sunny spell
const PUDDLE_MAX = 0.12;       // a low spot stops gathering run-off once its water is this deep
const REGION = 4;              // run-off gathers to the lowest spot of each REGION x REGION blocks (8 x 8 world units)
const DROP = 3;                // run-off is let down once a region has gathered this much (cell depth units)
const RAIN_CAP_D = 0.0025;     // rain adds at most this much depth over the whole window (net), the flood guard
const BANK_T = 600;            // seconds for the guard to forgive water that has soaked away or run off
const AIR_EVAP = 0.15;         // clear air dries the rain's puddles this fast (of a full sunny spell's), while there are any
const EDGE_D = 0.026;           // a puddle's most depth against a steep bank (sim.js seeps from 0.03)
const MAX_POND = 3000, HEAP = 6000;   // the most cells one puddle fill may cover, and its search's size

export class Weather {
  constructor({ scene, sand, extras, daylight, terrain, preserve, zoom, drawing, playing }) {
    this.sand = sand; this.extras = extras; this.daylight = daylight; this.preserve = preserve;
    this.zoom = zoom || (() => 16);
    this.drawing = drawing || (() => true);
    this.playing = playing || (() => true);
    this.mode = 'sunny';   // row 54: sunny by default; the parent controls may pick another (setMode)
    this.state = 'clear'; this.left = rnd(FIRST[0], FIRST[1]);
    this.cover = 0; this.sun = 0; this.rain = 0; this.litC = 0; this.litS = 0;
    this.forced = false;
    this.clock = 0; this.drift = 0;
    this.humid = 0;   // the air's dampness after a shower, 0..1 (slows the evaporation for a while)
    this.stats = { added: 0, evaporated: 0, drops: 0, ms: 0, frames: 0 };
    // the area the clouds drift over (wrapping round), a little past the map's edges, and the clouds' height
    if (preserve) {
      const m = 30;
      this.x0 = MAP_X0 - m; this.x1 = MAP_X1 + m; this.z0 = MAP_Z0 - m; this.z1 = MAP_Z1 + m;
      this.cy = (sand.yTop || 20) + 8; this.cr = [13, 21];
    } else {
      this.x0 = -58; this.x1 = 58; this.z0 = -58; this.z1 = 58;
      this.cy = 15; this.cr = [6, 10];
    }
    const a = Math.random() * Math.PI * 2;
    this.wind = [Math.cos(a), Math.sin(a)];
    this.windSpeed = preserve ? 1.1 : 0.55;   // world units a second
    this.makeClouds(scene);
    this.patchGround([terrain && terrain.mesh && terrain.mesh.material, terrain && terrain.material, preserve && preserve.far && preserve.far.mesh && preserve.far.mesh.material]);
    // the water band (see stepWater)
    const nb = sand.nb, nr = Math.ceil(nb / REGION);
    this.band = -1; this.bandAt = new Float64Array(nb);
    this.nr = nr;
    this.acc = new Float64Array(nr * nr);                 // run-off gathered in each region
    this.minK = new Int32Array(nr * nr).fill(-1);         // the lowest cell of each region (on the rows seen so far)
    this.minV = new Float64Array(nr * nr);
    this.bw = new Float64Array(nb); this.wetN = new Int32Array(nb); this.touched = new Uint8Array(nb); this.dried = new Uint8Array(nb);
    this.bank = 0;                                        // rain water added and not yet taken back (the flood guard)
    this.cap = RAIN_CAP_D * sand.n * sand.n;
    this.ox = sand.ox; this.oz = sand.oz;
    this.fills = []; this.tick = 0; this.dt = 1 / 60;
  }

  // ---------------- the cycle ----------------
  // test hook (window.excavate.weather.set('rain')): go to that weather now; with now, without the slow easing
  set(state, now = false) {
    if (!STATES[state]) return false;
    this.state = state; this.left = rnd(...STATES[state].dur); this.forced = true;
    if (now) {
      const S = STATES[state];
      this.cover = S.cover; this.sun = S.sun;
      const R = this.extras && this.extras.rain;
      if (R) R.level = S.rain;
    }
    return true;
  }

  // row 54: the grown-ups' weather pick. The sky moves to it at its own slow pace (the clouds gather or clear over
  // tens of seconds), so a change is never sudden for the twins.
  setMode(mode) {
    if (!WEATHER_MODES.includes(mode)) return false;
    if (mode === this.mode) return true;
    this.mode = mode; this.forced = false;
    if (mode === 'random') this.left = Math.min(this.left, rnd(20, 40));   // the cycle carries on from the sky as it is
    else this.pick();
    return true;
  }

  pick() {
    const day = this.daylight;
    const late = day && day.sessionLength - day.elapsed < NO_RAIN_END;
    let to;
    if (this.mode === 'sunny') to = 'clear';
    else if (this.mode === 'cloudy') to = 'cloudy';
    else if (this.mode === 'rain') to = this.state === 'rain' || late ? 'cloudy' : 'rain';
    else {
      const next = STATES[this.state].next;
      let r = Math.random(); to = next[0][0];
      for (const [s, p] of next) { if ((r -= p) <= 0) { to = s; break; } to = s; }
      if (late && to === 'rain') to = 'clear';
    }
    this.state = to; this.forced = false;
    this.left = this.mode === 'rain' && to === 'cloudy' && !late ? rnd(...RAIN_BREAK) : rnd(...STATES[to].dur);
  }

  update(dt) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const playing = this.playing();
    const day = this.daylight;
    if (playing) {
      if ((this.left -= dt) <= 0) this.pick();
      // the golden hour stays dry: a shower still going near the end gives way to the sun
      if (this.state === 'rain' && !this.forced && day && day.sessionLength - day.elapsed < NO_RAIN_END * 0.6) { this.state = 'sunny'; this.left = 60; }
    }
    const S = STATES[this.state];
    this.cover += (S.cover - this.cover) * Math.min(1, dt * 3 / COVER_EASE);
    this.sun += (S.sun - this.sun) * Math.min(1, dt * 3 / SUN_EASE);
    // the light eases in small steps: a quick redraw each time it has moved a step, not a redraw every frame (battery)
    const easing = Math.abs(this.cover - this.litC) + Math.abs(this.sun - this.litS) > LIGHT_STEP;
    if (easing) { this.litC = this.cover; this.litS = this.sun; }
    // the shower itself is extras.js's: it falls once the clouds have gathered, and its own scheduler is kept quiet
    const R = this.extras && this.extras.rain;
    if (R) {
      R.next = Infinity;
      R.left = this.state === 'rain' && this.cover > 0.75 ? 1 : 0;
      this.rain = R.level;
    }
    this.clock += dt; this.dt = dt;
    this.humid = this.rain > this.humid ? this.rain : Math.max(0, this.humid - dt / HUMID_T);
    const shown = this.updateClouds(dt);
    this.light();
    // wet sand dries faster in the sun (sim.js stepMoisture)
    this.sand.dryMul = 1 + DRY_SUN * this.sun;
    this.stepWater(this.rain, this.sun);
    // row 42: the same shower and drying on the preserve's far ground (damp.js), so the sim window never stands out
    // as a damp, dark square after a shower
    const far = this.preserve && this.preserve.far;
    const damp = far && far.stepDamp ? far.stepDamp(dt, this.rain, this.sand.dryMul) : false;
    if (typeof performance !== 'undefined') { this.stats.ms += performance.now() - t0; this.stats.frames++; }
    return (CLOUDS_DRAW && shown && playing) || (easing && playing) || this.rain > 0.001 || damp;
  }

  // the light: a little softer under the clouds, a little warmer and brighter in a sunny spell (after daylight.update,
  // which sets it all afresh each frame; extras.js dims it further for the shower itself)
  light() {
    const day = this.daylight;
    if (!day) return;
    const c = this.cover * (1 - this.rain), s = this.sun;
    if (c > 0.001) {
      day.sun.intensity *= 1 - 0.18 * c;
      day.bg.lerp(_cloudBg, 0.18 * c);
    }
    if (s > 0.001) {
      day.sun.intensity *= 1 + 0.1 * s;
      day.hemi.intensity *= 1 + 0.04 * s;
      day.tint.lerp(_sunTint, 0.12 * s);
      day.bg.lerp(_sunBg, 0.15 * s * (1 - day.mix));
    }
  }

  // ---------------- clouds ----------------
  makeClouds(scene) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index; geo.setAttribute('position', plane.attributes.position);
    const NI = NC * PUFFS, puff = new Float32Array(NI * 4), idx = new Float32Array(NI);
    this.clusters = [];
    const W = this.x1 - this.x0, D = this.z1 - this.z0;
    for (let c = 0; c < NC; c++) {
      const R = rnd(this.cr[0], this.cr[1]);
      // spread over the area on a jittered grid, so they never bunch up; each shows at its own amount of cloud cover
      const gx = c % 4, gz = (c / 4) | 0;
      this.clusters.push({ x: this.x0 + (gx + rnd(0.15, 0.85)) * W / 4, z: this.z0 + (gz + rnd(0.15, 0.85)) * D / 3, R,
        at: clamp(((c * 7) % NC) / NC * 0.9 + rnd(-0.05, 0.05), 0.03, 0.92) });
      for (let p = 0; p < PUFFS; p++) {
        const k = c * PUFFS + p, t = p / (PUFFS - 1) - 0.5;
        // a long low cloud: puffs in a row along x, the middle ones taller and bigger
        puff[k * 4] = t * R * 1.5 + rnd(-0.15, 0.15) * R;
        puff[k * 4 + 1] = (0.5 - Math.abs(t)) * R * 0.45 + rnd(0, 0.1) * R;
        puff[k * 4 + 2] = rnd(-0.3, 0.3) * R;
        puff[k * 4 + 3] = R * (0.75 + (0.5 - Math.abs(t)) * 0.9 + rnd(-0.1, 0.1));
        idx[k] = c;
      }
    }
    geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(puff, 4));
    geo.setAttribute('aIdx', new THREE.InstancedBufferAttribute(idx, 1));
    geo.instanceCount = NI;
    this.clU = [];
    for (let c = 0; c < NC; c++) this.clU.push(new THREE.Vector4());
    this.cloudU = { uCl: { value: this.clU }, uY: { value: this.cy }, uA: { value: 0 }, uTop: { value: new THREE.Color(1, 1, 1) }, uUnder: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute vec4 aPuff; attribute float aIdx; uniform vec4 uCl[${NC}]; uniform float uY;
        varying vec2 vUv; varying float vA; varying float vLift;
        void main() {
          vec4 cl = uCl[int(aIdx + 0.5)];
          vec4 mv = modelViewMatrix * vec4(cl.x + aPuff.x, uY + aPuff.y, cl.y + aPuff.z, 1.0);
          mv.xy += position.xy * aPuff.w;
          vUv = position.xy; vA = cl.z; vLift = aPuff.y / max(aPuff.w, 1e-3);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uA; uniform vec3 uTop, uUnder; varying vec2 vUv; varying float vA; varying float vLift;
        void main() {
          float r = length(vUv) * 2.0;
          float a = (1.0 - smoothstep(0.35, 1.0, r)) * vA * uA;
          if (a < 0.004) discard;
          vec3 col = mix(uUnder, uTop, clamp(0.55 + vUv.y * 1.3 + vLift * 0.4, 0.0, 1.0));
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.clouds = new THREE.Mesh(geo, mat);
    this.clouds.name = 'clouds';
    this.clouds.frustumCulled = false; this.clouds.visible = false; this.clouds.renderOrder = 8;
    this.clouds.matrixAutoUpdate = false;
    scene.add(this.clouds);
    // the shadows' uniforms, shared with the ground's shader (patchGround)
    this.shU = [];
    for (let c = 0; c < NC; c++) this.shU.push(new THREE.Vector4(0, 0, 1, 0));
    this.groundU = { uCloudSh: { value: this.shU }, uCloudOn: { value: 0 } };
  }

  updateClouds(dt) {
    const span = this.zoom();
    // shown only zoomed out: none at all in the close views, so they never sit over the play
    const zf = this.preserve ? smooth(34, 72, span) : smooth(28, 60, span);
    const show = zf * this.cover > 0.01;
    // they drift while the picture is drawn (and keep it drawing only during play), so they never jump after a rest
    if ((show && this.playing()) || this.drawing()) this.drift += dt * this.windSpeed;
    const W = this.x1 - this.x0, D = this.z1 - this.z0;
    const day = this.daylight;
    // the sun's direction, for where the shadows fall
    let sx = 0.4, sy = 1, sz = 0.6;
    if (day) { const p = day.sun.position, q = day.sun.target.position; sx = p.x - q.x; sy = Math.max(1, p.y - q.y); sz = p.z - q.z; }
    const lift = this.cy - (this.preserve ? 3.5 : 3.5);
    let anyShadow = 0;
    for (let c = 0; c < NC; c++) {
      const cl = this.clusters[c];
      let x = cl.x + this.wind[0] * this.drift, z = cl.z + this.wind[1] * this.drift;
      x = this.x0 + ((x - this.x0) % W + W) % W; z = this.z0 + ((z - this.z0) % D + D) % D;
      // each cluster comes and goes with the cloud cover, and fades out near the edges where it wraps round
      const e = Math.min(x - this.x0, this.x1 - x, z - this.z0, this.z1 - z);
      const a = smooth(cl.at, cl.at + 0.12, this.cover) * smooth(cl.R * 0.6, cl.R * 2.2, e);
      this.clU[c].set(x, z, a, 0);
      const s = SHADOW * a * (1 - 0.6 * (day ? day.mix : 0));
      this.shU[c].set(x - sx / sy * lift, z - sz / sy * lift, cl.R * 1.25, s);
      anyShadow = Math.max(anyShadow, s);
    }
    this.groundU.uCloudOn.value = anyShadow > 0.002 ? 1 : 0;
    this.clouds.visible = show;
    if (show) {
      const u = this.cloudU;
      u.uA.value = CLOUD_A * zf;
      // soft white tops and light grey undersides, a little greyer while it rains, warmed by the evening light
      const tint = day ? day.tint : _white;
      u.uTop.value.copy(_cloudTop).multiply(tint);
      u.uUnder.value.copy(_cloudUnder).lerp(_rainUnder, this.rain).multiply(tint);
    }
    return show;
  }

  // soft cloud shadows on the ground: a few lines added to the ground's toon shader (terrain.js and the preserve's
  // window and far ground), chained after its own onBeforeCompile. A dozen soft discs, skipped when there are none.
  patchGround(mats) {
    const seen = new Set();
    for (const mat of mats) {
      if (!mat || seen.has(mat) || typeof mat.onBeforeCompile !== 'function') continue;
      seen.add(mat);
      const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
      const U = this.groundU;
      mat.onBeforeCompile = (sh, r) => {
        prev.call(mat, sh, r);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vCloudXZ;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvCloudXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vCloudXZ;\nuniform vec4 uCloudSh[${NC}];\nuniform float uCloudOn;`)
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          if (uCloudOn > 0.5) {
            float cs = 0.0;
            for (int ci = 0; ci < ${NC}; ci++) {
              vec4 cc = uCloudSh[ci];
              vec2 cd = (vCloudXZ - cc.xy) / cc.z;
              cs += cc.w * (1.0 - smoothstep(0.2, 1.0, dot(cd, cd)));
            }
            gl_FragColor.rgb *= 1.0 - min(cs, 0.3);
          }`);
        sh.uniforms.uCloudSh = U.uCloudSh; sh.uniforms.uCloudOn = U.uCloudOn;
      };
      mat.customProgramCacheKey = () => prevKey() + '-clouds';
      mat.needsUpdate = true;
    }
    this.patched = seen.size;
  }

  // ---------------- water ----------------
  // One band (a row of blocks, the rows stepMoisture visits) a step. Rain falling on soaked ground runs off and is
  // gathered per region, with the rain falling on its puddles; when a region's whole row of bands has been seen, what it
  // gathered fills the region's lowest spot as a puddle (fillHollow), if that spot is a real low spot. The sun
  // (and, more slowly, plain clear air) evaporates standing water. The sea and the preserve's river and lake (shore 255)
  // are left alone. While only drying, a band is done every fourth frame (the water changes slowly then).
  stepWater(rain, sun) {
    const s = this.sand, n = s.n, nb = s.nb, B = BLOCK, nr = this.nr;
    if (s.ox !== this.ox || s.oz !== this.oz) { this.ox = s.ox; this.oz = s.oz; this.acc.fill(0); this.minK.fill(-1); this.fills.length = 0; }   // the preserve's window moved
    // puddles waiting to be filled: two a frame at most, so a busy moment never piles up
    for (let q = 0; q < 2 && this.fills.length; q++) { const [k, v] = this.fills.splice(0, 2); this.fillHollow(k, v); }
    this.bank = Math.max(0, this.bank - this.bank * this.dt / BANK_T);
    // clear air dries the rain's own puddles too, slowly (only while there are any, so a plain sunny day costs nothing)
    const air = this.bank > 1 ? AIR_EVAP * (1 - this.cover) * (1 - rain) : 0;
    const evap = Math.max(sun, air) * (1 - HUMID_EVAP * this.humid);
    if (rain <= 0.001 && evap <= 0.001) return;
    if (rain <= 0.001 && (this.tick = (this.tick + 1) % 4) !== 0) return;
    const bj = this.band = (this.band + 1) % nb;
    const el = Math.min(2, this.clock - this.bandAt[bj]);
    this.bandAt[bj] = this.clock;
    const room = this.bank < this.cap;
    const a = room ? RAIN_D * rain * el : 0, e = EVAP_D * evap * el;
    const runK = a * RUNOFF, rate = RAIN_D * rain;
    const h = s.h, w = s.w, m = s.m, shore = s.shore, mat = s.mat, pack = s.pack;
    const rj = (bj / REGION) | 0, RW = B * REGION;
    if (bj % REGION === 0) for (let ri = 0; ri < nr; ri++) { const r = rj * nr + ri; this.minK[r] = -1; this.minV[r] = Infinity; }
    const bw = this.bw, wetN = this.wetN, touched = this.touched, dried = this.dried;
    bw.fill(0); wetN.fill(0); touched.fill(0); dried.fill(0);
    let added = 0, gone = 0;
    const j0 = bj * B, j1 = Math.min(n, j0 + B);
    for (let j = j0; j < j1; j++) {
      for (let i = 0, k = j * n; i < n; i++, k++) {
        if (shore[k] >= 254) continue;   // the sea, the lake and the live river keep their own water
        const bi = (i / B) | 0;
        let wk = w[k];
        if (wk > 0) {
          if (e > 0) {
            const t = wk < e ? wk : e;
            wk -= t; gone += t; bw[bi] -= t; touched[bi] = 1;
            if (wk <= 1e-6) { gone += wk; bw[bi] -= wk; wk = 0; dried[bi] = 1; }
          }
          w[k] = wk;
          if (wk > 0) wetN[bi]++;
          if (a > 0) this.acc[rj * nr + ((i / RW) | 0)] += a;   // rain on a puddle: it joins the puddle's next fill
        } else if (runK > 0) {
          // run-off: from soaked ground, or wherever the shower comes down faster than this ground drinks
          const mk = m[k], soakd = mk > 0.55 ? RUNOFF * Math.min(1, (mk - 0.55) * 3.3) : 0;
          const shed = 1 - SOAK_K[mat[k]] * (1 - pack[k] * PACK_K) * (1 - mk) / rate;
          const r = shed > soakd ? shed : soakd;
          if (r > 0) {
            // a rut or a print right here keeps its share as a puddle; elsewhere it runs off down the patch
            let put = 0;
            if (i > 0 && i < n - 1 && j > 0 && j < n - 1) {
              const hk = h[k], lx = Math.min(h[k - 1], h[k + 1]), lz = Math.min(h[k - n], h[k + n]);
              const lip = lx > hk + DENT_EPS ? (lz > hk + DENT_EPS ? Math.min(lx, lz) : lx) : lz > hk + DENT_EPS ? lz : 0;
              if (lip > 0) { put = Math.min(a * DENT_GAIN * (r < 0.9 ? r : 0.9), lip - hk, DENT_MAX); if (put < 0) put = 0; }
            }
            if (put > 0) { wk = put; w[k] = put; added += put; bw[bi] += put; touched[bi] = 1; wetN[bi]++; }
            else this.acc[rj * nr + ((i / RW) | 0)] += a * (r < 0.9 ? r : 0.9);
          }
        }
        if (a > 0) {
          const r = rj * nr + ((i / RW) | 0), v = h[k] + wk;
          if (v < this.minV[r]) { this.minV[r] = v; this.minK[r] = k; }
        }
      }
    }
    // the sim's own water bookkeeping (as sim.js's soakResting keeps it), and a redraw of what changed
    for (let bi = 0; bi < nb; bi++) {
      if (!touched[bi]) continue;
      const b = bj * nb + bi;
      s.blockW[b] += bw[bi];
      if (bw[bi] > 0) s.wetBlock[b] = 1;
      if (!wetN[bi]) { s.wetBlock[b] = 0; s.blockW[b] = 0; }
      s.wdirty[b] = 1;
      if (dried[bi]) s.dirty[b] = 1;   // the ground a puddle has left shows too
    }
    s.waterTotal += added - gone;
    if (s.waterTotal < 0) s.waterTotal = 0;
    s.poured += added; s.dried += gone;
    this.bank = Math.max(0, this.bank + added - gone);
    this.stats.added += added; this.stats.evaporated += gone;
    // a region's rows all seen: what ran off is let down at its lowest spot, and runs on down to fill the hollows
    // below it (fillHollow)
    if (a > 0 && (bj % REGION === REGION - 1 || bj === nb - 1)) {
      for (let ri = 0; ri < nr; ri++) {
        const r = rj * nr + ri, k = this.minK[r];
        if (this.acc[r] < DROP) continue;
        const vol = this.acc[r];
        this.acc[r] = 0;
        if (k < 0) continue;
        if (this.fills.length < 32) this.fills.push(k, vol);
      }
    }
  }

  // Run-off of vol, let down at cell k0: it runs downhill to the bottom of the nearest hollow and fills it (fillOnce);
  // what overflows the hollow's rim runs on down to the next hollow, a few times at most (fill and spill, the way a
  // real puddle fills and spills over). Where it reaches the sea, the river or the edge of the window, it is let go.
  fillHollow(k0, vol) {
    const s = this.sand, n = s.n, N = n * n;
    if (this.bank >= this.cap) return 0;
    vol = Math.min(vol, this.cap - this.bank);
    if (!this.stamp) { this.stamp = new Int32Array(N); this.stampId = 0; this.hk = new Float64Array(HEAP); this.hv = new Int32Array(HEAP); this.pond = new Int32Array(MAX_POND); }
    let put = 0, k = this.descend(k0);
    for (let hop = 0; hop < 8 && k >= 0 && vol > 1e-3; hop++) {
      const got = this.fillOnce(k, vol);
      put += got; vol -= got;
      if (this.spill < 0) break;
      k = this.descend(this.spill);
    }
    if (put > 0) {
      s.waterTotal += put; s.poured += put;
      this.bank += put; this.stats.added += put; this.stats.drops++;
    }
    return put;
  }

  // from cell k downhill (steepest of the four neighbours, by the water's surface) to the bottom of its hollow; -1 if it
  // runs into the sea or the river, or off the window
  descend(k) {
    const s = this.sand, n = s.n, h = s.h, w = s.w, shore = s.shore;
    for (let step = 0; step < 600; step++) {
      if (shore[k] === 255) return -1;
      const i = k % n, j = (k / n) | 0;
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) return -1;
      let best = k, bv = h[k] + w[k];
      for (const kk of [k - 1, k + 1, k - n, k + n]) { const v = h[kk] + w[kk]; if (v < bv) { bv = v; best = kk; } }
      if (best === k) return k;
      k = best;
    }
    return -1;
  }

  // Fill the hollow round its bottom cell k0 with up to vol of water, at rest: the water's level rises evenly over the
  // lowest cells round it (a flood from the lowest up), never more than PUDDLE_MAX above k0's ground. If it reaches the
  // rim (ground beyond that falls away), this.spill is set to the cell over the rim. The water is set down level, so
  // the sim has nothing to move and stays asleep; the ground under it is soaked. Returns the water put down.
  fillOnce(k0, vol) {
    const s = this.sand, n = s.n, h = s.h, w = s.w, m = s.m, shore = s.shore, nb = s.nb, B = BLOCK;
    this.spill = -1;
    if (++this.stampId > 2e9) { this.stamp.fill(0); this.stampId = 1; }
    const stamp = this.stamp, id = this.stampId, hk = this.hk, hv = this.hv, pond = this.pond;
    let hn = 0, np = 0, L = h[k0] + w[k0], top = h[k0] + PUDDLE_MAX;   // top: PUDDLE_MAX over the puddle's lowest ground
    if (L >= top) return 0;
    const push = (key, k) => {
      if (hn >= HEAP) return;
      let c = hn++;
      while (c > 0) { const p = (c - 1) >> 1; if (hk[p] <= key) break; hk[c] = hk[p]; hv[c] = hv[p]; c = p; }
      hk[c] = key; hv[c] = k;
    };
    const pop = () => {
      const k = hv[0], last = --hn, key = hk[last], val = hv[last];
      let c = 0;
      for (;;) { let l = 2 * c + 1; if (l >= hn) break; if (l + 1 < hn && hk[l + 1] < hk[l]) l++; if (hk[l] >= key) break; hk[c] = hk[l]; hv[c] = hv[l]; c = l; }
      if (hn > 0) { hk[c] = key; hv[c] = val; }
      return k;
    };
    stamp[k0] = id; push(L, k0);
    let sea = false;
    while (hn > 0) {
      const key = hk[0], k = pop();
      if (key > L) {
        const lim = Math.min(key, top), need = (lim - L) * np;
        if (vol < need) { L += vol / np; vol = 0; break; }
        vol -= need; L = lim;
        if (lim < key) break;                  // as deep as a puddle gets
      } else if (key < L - 0.003) { this.spill = k; break; }   // over the rim the ground falls away: the rest runs on
      pond[np++] = k; stamp[k] = -id;
      if (h[k] + PUDDLE_MAX < top) { top = h[k] + PUDDLE_MAX; if (L >= top) break; }
      if (np >= MAX_POND) break;               // a wide flat floor: the rest soaks away
      const i = k % n, j = (k / n) | 0;
      for (let q = 0; q < 4; q++) {
        const kk = q === 0 ? (i > 0 ? k - 1 : -1) : q === 1 ? (i < n - 1 ? k + 1 : -1) : q === 2 ? (j > 0 ? k - n : -1) : (j < n - 1 ? k + n : -1);
        if (kk < 0 || stamp[kk] === id || stamp[kk] === -id) continue;
        stamp[kk] = id;
        if (shore[kk] === 255) { sea = true; break; }   // it reaches the sea (or the river): it would run in there
        push(h[kk] + w[kk], kk);
      }
      if (sea) break;
    }
    // a tiny dimple filled to its brim on the way down is passed over (no specks of water too thin to see)
    if (this.spill >= 0 && L - h[k0] - w[k0] < 0.006) return 0;
    // where a thin bank has lower ground beyond it the puddle stays shallow there (EDGE_D), so sim.js's seepage (which
    // starts at 0.03 deep) never finds it a pond to leak from: a leak would wake the water sim for the rest of the shower
    for (let p = 0; p < np; p++) {
      const k = pond[p];
      if (L - h[k] <= EDGE_D) continue;
      const i = k % n, j = (k / n) | 0;
      for (let q = 0; q < 4; q++) {
        const di = q === 0 ? 1 : q === 1 ? -1 : 0, dj = q === 2 ? 1 : q === 3 ? -1 : 0;
        const i1 = i + di, j1 = j + dj;
        if (i1 < 0 || j1 < 0 || i1 >= n || j1 >= n || stamp[j1 * n + i1] === -id || h[j1 * n + i1] <= L) continue;
        let leak = false;
        for (let t = 2; t <= 10; t++) {
          const it = i + di * t, jt = j + dj * t;
          if (it < 0 || jt < 0 || it >= n || jt >= n) break;
          const kt = jt * n + it;
          if (shore[kt] === 255) break;
          if (h[kt] + w[kt] < L - 0.03) { leak = true; break; }
          if (h[kt] <= L) break;
        }
        if (leak) { L = h[k] + EDGE_D; this.spill = -1; break; }
      }
    }
    let put = 0;
    for (let p = 0; p < np; p++) {
      const k = pond[p], d = L - h[k] - w[k];
      if (d <= 1e-6) continue;
      w[k] += d; m[k] = 1; put += d;
      const b = (((k / n) | 0) / B | 0) * nb + ((k % n) / B | 0);
      s.blockW[b] += d; s.wetBlock[b] = 1; s.wdirty[b] = 1; s.dirty[b] = 1;
    }
    return put;
  }
}

const _white = new THREE.Color(1, 1, 1);
const _cloudTop = new THREE.Color('#ffffff'), _cloudUnder = new THREE.Color('#dfe6ef'), _rainUnder = new THREE.Color('#bcc8d6');
const _cloudBg = new THREE.Color('#cfdbe3'), _sunBg = new THREE.Color('#aedcf7'), _sunTint = new THREE.Color('#fff6e6');
