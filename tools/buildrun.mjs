// Excavate's build-to-finish check (Lane C, row 77). Eddie: "did you actually watch any simulations of this build a
// design print in a random location? to verify the logic is legit?" Each run picks a scene card (lake, road, hill,
// nature, castle, quarry), lays it at a random spot with a random quarter turn, in the sandbox or in the Nature
// Preserve, presses the check, and lets the fleet build it until the build ends (or up to 20 game minutes). It reports:
//   end      game seconds from the press until the build ended (all parts done or skipped), and why it ended
//   on plan  the share of the plan's work-area cells within the plan's own tolerance (TOL, buildplan.js) at the end, and
//            at the start (what was already right), and the mean height miss
//   parts    each part: when it started, when it ended, done or skipped, how much of it got done, and why a skipped
//            part was skipped (no machine came, it stalled, over its budget, out of time, dropped by the plan)
//   stuck    a machine on the build that did not move for 20 s or more while it had a drive to do, or stood idle on
//            the build for 45 s or more: who, where, for how long
// and saves a time-lapse of the run as an animated PNG (a picture every few game seconds, seen from above: the sand
// with its machines on the left, the plan check on the right: green within tolerance, orange too high, blue too low),
// with a page (index.html) that shows them all with their numbers.
//
//   node tools/buildrun.mjs [scene ...] [--modes sandbox,preserve] [--seeds 1,2,3] [--secs 1200] [--jobs 4]
//                           [--out <dir>] [--noframes] [--json] [--min <on plan %>] [--gate]
// Default: every scene, both places, seeds 1 to 3, frames to /mnt/project-files/excavate/buildruns/ (or ./buildruns
// when that folder is missing). --min: exit 1 if any run ends with less than that share on plan, never ends, or fails
// (the short check on every push uses it). Needs Node 18+ and nothing else (the game loads with a stand-in for three,
// through tools/world/harness.mjs).
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);

// ------------------------------------------------------------------ pictures: PNG and animated PNG, no packages
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length), t = Buffer.from(type, 'ascii');
  out.writeUInt32BE(data.length, 0); t.copy(out, 4); data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([t, data])), 8 + data.length);
  return out;
}
// each row with the PNG filter (none, left or up) that leaves the smallest numbers: smooth sand pictures pack far better
const rowsOf = (rgb, w, h) => {
  const L = w * 3, raw = Buffer.alloc((L + 1) * h), t = [Buffer.alloc(L), Buffer.alloc(L), Buffer.alloc(L)];
  for (let y = 0; y < h; y++) {
    const o = y * L;
    let best = 0, bs = Infinity;
    for (let f = 0; f < 3; f++) {
      const T = t[f]; let sum = 0;
      for (let x = 0; x < L; x++) { const v = rgb[o + x], p = f === 1 ? (x >= 3 ? rgb[o + x - 3] : 0) : f === 2 ? (y ? rgb[o - L + x] : 0) : 0; const d = (v - p) & 255; T[x] = d; sum += d < 128 ? d : 256 - d; }
      if (sum < bs) { bs = sum; best = f; }
    }
    raw[y * (L + 1)] = best; t[best].copy(raw, y * (L + 1) + 1);
  }
  return zlib.deflateSync(raw, { level: 9 });
};
// frames: [Buffer rgb], each w x h; delay: seconds a frame shows; the last frame holds a little longer
export function apng(frames, w, h, delay = 0.1, hold = 2) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const parts = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  const actl = Buffer.alloc(8); actl.writeUInt32BE(frames.length, 0); actl.writeUInt32BE(0, 4);
  if (frames.length > 1) parts.push(chunk('acTL', actl));
  let seq = 0;
  frames.forEach((f, i) => {
    const z = rowsOf(f, w, h);
    if (frames.length > 1) {
      const fc = Buffer.alloc(26); fc.writeUInt32BE(seq++, 0); fc.writeUInt32BE(w, 4); fc.writeUInt32BE(h, 8);
      fc.writeUInt16BE(Math.round((i === frames.length - 1 ? hold : delay) * 100), 20); fc.writeUInt16BE(100, 22);
      parts.push(chunk('fcTL', fc));
    }
    if (i === 0) parts.push(chunk('IDAT', z));
    else { const sq = Buffer.alloc(4); sq.writeUInt32BE(seq++, 0); parts.push(chunk('fdAT', Buffer.concat([sq, z]))); }
  });
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

// a small 5 x 7 font for the line under each picture
const FONT = {
  A: '0e11111f111111', B: '1e11111e11111e', C: '0e11101010110e', D: '1c12111111121c', E: '1f10101e10101f', F: '1f10101e101010',
  G: '0e11101713110f', H: '1111111f111111', I: '0e04040404040e', J: '0701010101110e', K: '11121418141211', L: '1010101010101f',
  M: '111b1515111111', N: '11111915131111', O: '0e11111111110e', P: '1e11111e101010', Q: '0e111111151209', R: '1e11111e141211',
  S: '0f10100e01011e', T: '1f040404040404', U: '1111111111110e', V: '11111111110a04', W: '11111115151b11', X: '11110a040a1111',
  Y: '11110a04040404', Z: '1f01020408101f', 0: '0e11131519110e', 1: '040c040404040e', 2: '0e11010204081f', 3: '1f020402011110e'.slice(0, 14),
  4: '02060a121f0202', 5: '1f101e0101110e', 6: '0608101e11110e', 7: '1f010204080808', 8: '0e11110e11110e', 9: '0e11110f01020c',
  ':': '00040400040400', '%': '18190204081303', '.': '0000000000000c', '/': '00010204081000', '-': '0000001f000000', ' ': '00000000000000',
};
function text(img, W, x, y, s, col, sc = 2) {
  for (const ch of s.toUpperCase()) {
    const g = FONT[ch] || FONT[' '];
    for (let r = 0; r < 7; r++) {
      const bits = parseInt(g.slice(r * 2, r * 2 + 2), 16);
      for (let c = 0; c < 5; c++) if (bits & (16 >> c)) for (let a = 0; a < sc; a++) for (let b = 0; b < sc; b++) put(img, W, x + c * sc + a, y + r * sc + b, col);
    }
    x += 6 * sc;
  }
  return x;
}
function put(img, W, x, y, col, a = 1) {
  if (x < 0 || y < 0 || x >= W) return;
  const k = (y * W + x) * 3;
  if (k + 2 >= img.length) return;
  if (a >= 1) { img[k] = col[0]; img[k + 1] = col[1]; img[k + 2] = col[2]; }
  else { img[k] += (col[0] - img[k]) * a; img[k + 1] += (col[1] - img[k + 1]) * a; img[k + 2] += (col[2] - img[k + 2]) * a; }
}

// ------------------------------------------------------------------ one run (inside the harness)
if (argv[0] === '--one') {
  const [, MODE, SCENE, SEED, SECS, OUTF, FRAMEF] = argv;
  const seed = +SEED, pre = MODE === 'preserve';
  const q = `?${pre ? 'preserve=1&' : ''}skip=1&seed=${seed}${process.env.SEASON ? '&season=' + process.env.SEASON : ''}`;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(q, { fixedDice: seed * 7919 + 12345 });
  const { GROUND } = await import(path.join(process.cwd(), 'src/materials.js'));
  const { TOL, Z } = await import(path.join(process.cwd(), 'src/buildplan.js'));
  const ZNAME = Object.fromEntries(Object.entries(Z).map(([k, v]) => [v, k]));
  const S = X.sand;
  // the spot and the turn: its own dice (the scene, the place and the seed), so a run can be repeated alone
  let dice = (seed * 2654435761 + [...SCENE + MODE].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  const G = S.ground, g = {};
  const land = (x, z) => { if (!G) return true; G.at(x, z, g); return g.on !== false && (g.water || 0) < 0.05 && (g.slope || 0) < 0.6; };
  const rot = (rnd() * 4) | 0;
  let x = 0, z = 0;
  for (let t = 0; t < 500; t++) {
    if (pre) { x = (rnd() * 2 - 1) * 64; z = (rnd() * 2 - 1) * 64; if (!land(x, z)) continue; let ok = true; for (let a = 0; a < 8 && ok; a++) ok = land(x + Math.cos(a * 0.785) * 7, z + Math.sin(a * 0.785) * 7); if (!ok) continue; }
    else { const h = S.size / 2 - 11; x = (rnd() * 2 - 1) * h; z = (rnd() * 2 - 1) * h; }
    break;
  }
  if (pre && X.preserve) {
    const PV = X.preserve;
    if (PV.cam) { PV.cam.target.x = x; PV.cam.target.z = z; }
    if (PV.reach) PV.reach(x, z);
    run(0.5);
  }
  const area = { x, z, ra: 12, rb: 9, rot };
  const res = { mode: MODE, scene: SCENE, seed, spot: [+x.toFixed(1), +z.toFixed(1)], turn: rot };
  const out = (o) => { fs.writeFileSync(OUTF, JSON.stringify({ ...res, ...o })); process.exit(0); };
  if (!X.builder.build(SCENE, area, { go: true })) out({ err: 'the build did not start' });
  const W = X.builder.work, J = W.J, P = J.P, RN = P.RN;
  const GMS = J.gather ? J.gather.ms.slice() : [];
  if (process.env.PROBE_OWN) process.stderr.write(`gather: ${J.gather ? J.gather.ms.map((m) => m.kind).join(' ') : 'none'}; fleet: ${X.fleet.filter((m) => m.root).map((m) => `${m.kind}@${Math.round(Math.hypot(m.root.position.x - P.cx, m.root.position.z - P.cz))}${m.parked ? 'P' : ''}`).join(' ')}\n`);
  res.at = [+P.cx.toFixed(1), +P.cz.toFixed(1)];
  const onPlan = () => {
    let ok = 0, near = 0, miss = 0;
    for (const c of P.list) { const d = Math.abs(P.curAt(c) - P.T[c]); if (d <= TOL) ok++; if (d <= 0.25) near++; miss += d; }
    const n = P.list.length || 1;
    // water: a planned pool cell holds water up to near its level (the sand under it low enough to hold some)
    let wn = 0, wok = 0;
    for (const c of P.list) if (P.WT[c] === P.WT[c]) { wn++; if (P.surfAt(c) >= P.WT[c] - 0.06 && P.surfAt(c) - P.curAt(c) > 0.03) wok++; }
    // by zone: within tolerance, too high, too low (what each part of the scene came to)
    const zones = {};
    // high: the ground stands above the plan (not dug deep enough, or built too high); low: below it (dug too deep,
    // or not built up enough); untouched: off the plan and within 3 cm of where it began (no machine worked it)
    for (const c of P.list) {
      const zn = ZNAME[P.ZN[c]] || '?', cur = P.curAt(c), d = cur - P.T[c], e = zones[zn] || (zones[zn] = { n: 0, ok: 0, high: 0, low: 0, untouched: 0, want: 0 });
      e.n++; e.want += P.T[c] - (H0 ? H0[c] : cur);
      if (Math.abs(d) <= TOL) e.ok++; else { if (d > 0) e.high++; else e.low++; if (H0 && Math.abs(cur - H0[c]) < 0.03) e.untouched++; }
    }
    for (const e of Object.values(zones)) e.want = +(e.want / e.n).toFixed(2);
    return { ok: +(ok / n * 100).toFixed(1), near: +(near / n * 100).toFixed(1), miss: +(miss / n).toFixed(3), water: wn ? +(wok / wn * 100).toFixed(1) : null, cells: P.list.length, zones };
  };
  let H0 = null;
  res.start = onPlan();
  H0 = new Float32Array(RN * RN); for (const c of P.list) H0[c] = P.curAt(c);
  const fleet = X.fleet.filter((m) => m.root && m.kind !== 'crane');
  const name = (m) => m.label || m.kind;
  const DT = 0.25, END = +SECS;
  const parts = new Map(J.parts.map((p) => [p, { id: p.id, kind: p.kind, state: p.state, start: null, end: null, why: null, cells: p.cells.length, ran: false }]));
  const mv = new Map(fleet.map((m) => [m, { x: m.root.position.x, z: m.root.position.z, h: m.heading || 0, load: m.load || 0, tilt: m.tilt || 0, at: 0, drive: 0, ev: null }]));
  const stuck = [];
  let t = 0, endT = null, endWhy = null, surveyT = null, gone = null;
  // the preserve's sim window: where it was when the plan was laid, and every move after (a plan lies on its grid)
  const win0 = [S.ox || 0, S.oz || 0], moves = [];
  let endMeasure = null, endPic = null;
  // the pictures: the whole sim window, two sand cells a pixel, the sand on the left and the plan check on the right
  // the picture shows a square round the plan (at least 30 m across, more for a big scene), inside the sim window
  const n = S.n, PW = 256, GAP = 6, BAR = 22, IW = PW * 2 + GAP, IH = PW + BAR;
  const VS = Math.min(S.size, Math.max(30, 2 * Math.max(P.ex, P.ez) + 10)), MPP = VS / PW;
  const wh = S.size / 2, wox = S.ox || 0, woz = S.oz || 0;
  const vx0 = wox + Math.max(-wh, Math.min(wh - VS, P.cx - wox - VS / 2)), vz0 = woz + Math.max(-wh, Math.min(wh - VS, P.cz - woz - VS / 2));
  const cellOf = (wx, wz) => { const i = Math.max(0, Math.min(n - 1, Math.floor((wx - wox + wh) / S.dx))), j = Math.max(0, Math.min(n - 1, Math.floor((wz - woz + wh) / S.dx))); return j * n + i; };
  const frames = [], FR = FRAMEF && FRAMEF !== '-' ? +(process.env.FRAME_SECS || 5) : 0;
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const MAT = GROUND.map((gd) => [hex(gd.col[0]), hex(gd.col[1])]);
  const KC = {}; const KCOL = [[230, 60, 40], [250, 200, 30], [40, 120, 230], [140, 60, 200], [20, 170, 90], [240, 120, 20], [230, 80, 160], [30, 190, 200], [120, 80, 40], [200, 200, 200]];
  const kcol = (k) => KC[k] || (KC[k] = KCOL[Object.keys(KC).length % KCOL.length]);
  const CW = P.per * S.dx / MPP;   // a work-area cell's width in pixels
  const cellPx = (c) => { const ri = c % RN, rj = (c / RN) | 0; return [(ri * P.per * S.dx - wh + wox - vx0) / MPP, (rj * P.per * S.dx - wh + woz - vz0) / MPP]; };
  const inPlan = new Uint8Array(RN * RN); for (const c of P.list) inPlan[c] = 1;
  function picture(label) {
    const img = Buffer.alloc(IW * IH * 3, 24);
    const H = S.h, Wt = S.w, M = S.mat, Mo = S.m;
    const st = Math.max(S.dx, MPP);
    for (let y = 0; y < PW; y++) for (let x2 = 0; x2 < PW; x2++) {
      const wx = vx0 + (x2 + 0.5) * MPP, wz = vz0 + (y + 0.5) * MPP, k = cellOf(wx, wz);
      const hl = H[cellOf(wx - st, wz)] + Wt[cellOf(wx - st, wz)], hr = H[cellOf(wx + st, wz)] + Wt[cellOf(wx + st, wz)];
      const hu = H[cellOf(wx, wz - st)] + Wt[cellOf(wx, wz - st)], hd = H[cellOf(wx, wz + st)] + Wt[cellOf(wx, wz + st)];
      const sh = Math.max(0.45, Math.min(1.35, 1 + ((hl - hr) + (hu - hd)) * 0.55 / st));
      const mc = MAT[M[k]] || MAT[0], c0 = (Mo[k] || 0) > 0.45 ? mc[1] : mc[0];
      let r = c0[0] * sh, gg = c0[1] * sh, b = c0[2] * sh;
      const w = Wt[k];
      if (w > 0.01) { const a = Math.min(0.85, 0.35 + w * 1.5); r += (40 - r) * a; gg += (120 - gg) * a; b += (210 - b) * a; }
      const L = (y * IW + x2) * 3;
      img[L] = Math.min(255, r); img[L + 1] = Math.min(255, gg); img[L + 2] = Math.min(255, b);
      // the plan check: grey relief, the plan's cells tinted by how far they are from the plan
      const gr = Math.min(255, 150 * sh), R2 = (y * IW + x2 + PW + GAP) * 3;
      img[R2] = gr; img[R2 + 1] = gr; img[R2 + 2] = gr;
    }
    for (const c of P.list) {
      const d = P.curAt(c) - P.T[c], [px, py] = cellPx(c);
      const col = Math.abs(d) <= TOL ? [40, 200, 70] : d > 0 ? [250, 130, 20] : [40, 110, 240];
      const a = Math.abs(d) <= TOL ? 0.75 : Math.min(0.95, 0.5 + Math.abs(d) * 0.5);
      for (let b = Math.floor(py); b < Math.floor(py + CW); b++) for (let a2 = Math.floor(px); a2 < Math.floor(px + CW); a2++) if (a2 >= 0 && a2 < PW && b >= 0 && b < PW) put(img, IW, PW + GAP + a2, b, col, a);
      // the plan's edge on the sand picture: a faint white line round it
      const ri = c % RN, rj = (c / RN) | 0;
      const edge = !inPlan[c - 1] || !inPlan[c + 1] || !inPlan[c - RN] || !inPlan[c + RN];
      if (edge && (ri + rj) % 2 === 0 && px >= 0 && px < PW - 2 && py >= 0) put(img, IW, Math.floor(px + CW / 2), Math.floor(py + CW / 2), [255, 255, 255], 0.9);
    }
    // the machines: a dot their size, coloured by kind, with a line where they face; dim when not on the build
    const ppm = 1 / MPP;
    for (const m of fleet) {
      const p = m.root.position;
      let mx = (p.x - vx0) * ppm, mz = (p.z - vz0) * ppm;
      const off = mx < 0 || mz < 0 || mx >= PW || mz >= PW;
      mx = Math.max(2, Math.min(PW - 3, mx)); mz = Math.max(2, Math.min(PW - 3, mz));
      const on = J.owner && J.owner.has(m), col = kcol(m.kind), rr = Math.max(2, (m.radius || 1.5) * ppm * (off ? 0.4 : 0.8));
      for (const side of [0, PW + GAP]) {
        for (let b = -rr - 1; b <= rr + 1; b++) for (let a = -rr - 1; a <= rr + 1; a++) {
          const d = Math.hypot(a, b);
          if (d <= rr) put(img, IW, Math.round(side + mx + a), Math.round(mz + b), col, on ? 1 : 0.55);
          else if (d <= rr + 1) put(img, IW, Math.round(side + mx + a), Math.round(mz + b), [10, 10, 10], 0.8);
        }
        const hd = m.heading || 0;
        for (let s2 = 0; s2 < rr + 4; s2++) put(img, IW, Math.round(side + mx + Math.sin(hd) * s2), Math.round(mz + Math.cos(hd) * s2), [20, 20, 20]);
      }
    }
    text(img, IW, 6, PW + 4, label, [235, 235, 235], 2);
    return img;
  }
  const lab = () => {
    const op = onPlan(), mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    return `${SCENE} ${pre ? 'preserve' : 'sandbox'} ${seed}  ${mm}:${String(ss).padStart(2, '0')}  on plan ${Math.round(op.ok)}%${endT !== null ? '  ended' : ''}`;
  };
  let nextFrame = 0;
  const PROBE = +(process.env.PROBE || 0);
  for (let k = 0; t < END; k++) {
    run(DT); t = +(t + DT).toFixed(2);
    if (W.J !== J && !J.ending && gone === null) { gone = t; endWhy = 'the build was dropped (' + (W.J ? 'another build' : 'nothing building') + ')'; }
    if (surveyT === null && J.planned) surveyT = t;
    { const lw = moves.length ? moves[moves.length - 1] : [0, ...win0]; if ((S.ox || 0) !== lw[1] || (S.oz || 0) !== lw[2]) moves.push([t, S.ox || 0, S.oz || 0]); }
    for (const [p, R] of parts) {
      if (p.state === R.state) continue;
      if (p.state === 'run' && R.start === null) { R.start = t; R.ran = true; }
      if (p.state === 'done' || p.state === 'skip') {
        R.end = t;
        if (p.state === 'skip') {
          if (!R.ran) R.why = p.dropped ? 'left out by the plan' : J.t > 330 ? 'out of time before it started' : p.waitT > 18 ? 'no machine came' : 'no machine of its kind';
          else R.why = J.t > 330 ? 'out of time' : p.t > (p.def.budget || 150) ? 'over its budget' : (p.lonely || 0) > 18 ? 'its machines were taken' : p.t - p.gainT > 40 ? 'stalled (no progress for 40 s)' : 'stopped';
        } else if (J.t > 330 && p.cells.length && p.nDone < p.cells.length) R.why = 'out of time';
        R.done = p.cells.length ? Math.round((p.nDone || 0) / p.cells.length * 100) : 100;
      }
      R.state = p.state;
    }
    // stuck and idle machines on the build
    for (const m of fleet) {
      const L = mv.get(m), p = m.root.position;
      const moved = Math.hypot(p.x - L.x, p.z - L.z) + Math.abs((m.heading || 0) - L.h) * 1.5 > 0.4 || Math.abs((m.load || 0) - L.load) > 1 || Math.abs((m.tilt || 0) - L.tilt) > 0.1 || m.state === 'working';
      const on = !J.ending && J.owner && J.owner.has(m);
      if (moved || !on) {
        if (L.ev) { L.ev.secs = +(t - L.ev.from).toFixed(0); L.ev = null; }
        L.x = p.x; L.z = p.z; L.h = m.heading || 0; L.load = m.load || 0; L.tilt = m.tilt || 0; L.at = t; continue;
      }
      const st = m.steps && m.steps[0], drv = st && st.k === 'drive' && !st.hold;
      const still = t - L.at;
      if (!L.ev && ((drv && still >= 20) || still >= 45)) {
        const part = J.owner.get(m);
        L.ev = { who: name(m), from: +L.at.toFixed(0), secs: +still.toFixed(0), at: [+p.x.toFixed(1), +p.z.toFixed(1)], part: part && part.id, what: drv ? 'stuck on a drive' + (st.queue ? ' (queue)' : st.giveWay ? ' (giving way)' : '') : 'idle on the build (' + (m.state || '?') + (st ? '/' + st.k : '') + ')' };
        stuck.push(L.ev);
      } else if (L.ev) L.ev.secs = +still.toFixed(0);
    }
    if (endT === null && J.ending) {
      endT = t;
      // measured now, on the grid the plan was laid on: the preserve's window may slide away once the build is over
      endMeasure = onPlan();
      if (FR) endPic = picture(lab());
      const left = [...parts.values()].filter((R) => R.state !== 'done' && R.state !== 'skip');
      endWhy = endWhy || (J.t > 330 ? 'out of time (the build may take 330 s)' : left.length ? 'cancelled' : 'every part done or skipped');
    }
    if (process.env.TRACK && t % 2 === 0 && t >= +(process.env.TRACK_FROM || 0) && endT === null) for (const m of X.fleet) if (m.kind === process.env.TRACK && J.owner.has(m)) {
      const q = m.root.position, dv = m.drive, st = m.steps && m.steps[0];
      const nb = X.fleet.filter((o) => o !== m && o.root && Math.hypot(o.root.position.x - q.x, o.root.position.z - q.z) < 7).map((o) => `${o.kind}:${o.state}@${o.root.position.x.toFixed(1)},${o.root.position.z.toFixed(1)}`).join(' ');
      process.stderr.write(`  near{${nb}}\n`);
      process.stderr.write(`  ${t}s ${m.kind} ${m.state} at ${q.x.toFixed(1)},${q.z.toFixed(1)} h ${(m.heading || 0).toFixed(2)} drive ${dv ? dv.x.toFixed(1) + ',' + dv.z.toFixed(1) + (dv.aside ? ' aside' : '') : '-'} target ${m.target ? m.target.x.toFixed(1) + ',' + m.target.z.toFixed(1) : '-'} step ${st ? st.k + (st.hold ? ' hold' : '') + (st.queue ? ' queue' : '') : '-'} plan ${P.cx.toFixed(1)},${P.cz.toFixed(1)}\n`);
    }
    if (PROBE && t % PROBE === 0 && endT === null) {
      // a line of what each part and zone is doing (stderr; PROBE=seconds between lines)
      const zs = {};
      for (const c of P.list) { const zn = ZNAME[P.ZN[c]] || '?', e = zs[zn] || (zs[zn] = [0, 0, 0]); e[0]++; e[1] += P.curAt(c) - P.T[c]; e[2] += P.surfAt(c) - P.curAt(c); }
      const ps = J.parts.filter((p) => p.state === 'run').map((p) => `${p.id}:${p.cells.length ? Math.round(p.nDone / p.cells.length * 100) : '-'}%${p.kind === 'water' ? ` add ${Math.round(p.added)}/${Math.round(p.need)}` : ''} [${p.machines.map((m) => m.kind + ':' + m.state).join(',')}]`);
      const own = [...J.owner.keys()].filter((m) => m.root).map((m) => `${m.kind}:${m.state}@${Math.round(Math.hypot(m.root.position.x - P.cx, m.root.position.z - P.cz))}m${S.inside && !S.inside(m.root.position.x, m.root.position.z, 0) ? '(out)' : ''}${X.fleet.travel && X.fleet.travel.driving && X.fleet.travel.driving(m) ? '(trip)' : ''}`);
      if (process.env.PROBE_OWN) ps.push('own{' + own.join(' ') + '}');
      if (process.env.PROBE_OWN) ps.push('gath{' + GMS.map((m) => `${m.kind}:${m.state}@${Math.round(Math.hypot(m.root.position.x - P.cx, m.root.position.z - P.cz))}${X.fleet.travel && X.fleet.travel.driving && X.fleet.travel.driving(m) ? '(trip)' : ''}${J.owner.has(m) ? '(own)' : ''}${m.orders && m.orders.length ? '(ord' + m.orders.length + ')' : ''}${m.job ? '(job)' : ''}${m.helping ? '(help)' : ''}${m.area ? '(area)' : ''}`).join(' ') + '}');
      process.stderr.write(`${t}s ${ps.join(' ')} | ${Object.entries(zs).map(([k, e]) => `${k} err ${(e[1] / e[0]).toFixed(2)} w ${(e[2] / e[0]).toFixed(2)}`).join(', ')}\n`);
    }
    if (FR && t >= nextFrame && endT === null) { frames.push(picture(lab())); nextFrame += FR; }
    if ((endT !== null && t > endT + 3) || (gone !== null && t > gone + 3)) break;
  }
  const end = endMeasure || onPlan();
  if (FR) { const last = endPic || picture(lab()); frames.push(last); fs.writeFileSync(FRAMEF, apng(frames, IW, IH, 0.12, 3)); fs.writeFileSync(FRAMEF.replace(/\.png$/, '-end.png'), apng([last], IW, IH)); }
  for (const L of mv.values()) if (L.ev) L.ev.secs = +(t - L.ev.from).toFixed(0);
  out({
    end: endT, endWhy: endWhy || 'never ended in ' + END + ' s', win: win0, winMoves: moves.slice(0, 20), buildSecs: +J.t.toFixed(0), surveyT, ...(gone !== null ? { dropped: gone } : {}),
    onPlan: end.ok, near: end.near, miss: end.miss, water: end.water, cells: end.cells, startOnPlan: res.start.ok, startMiss: res.start.miss, startWater: res.start.water,
    zones: end.zones, startZones: res.start.zones,
    parts: [...parts.values()].map((R) => ({ id: R.id, kind: R.kind, state: R.state, start: R.start, end: R.end, done: R.done, why: R.why })),
    stuck: stuck.filter((e) => e.secs >= 20).sort((a, b) => b.secs - a.secs).slice(0, 12),
    frames: frames.length,
  });
}

// ------------------------------------------------------------------ the driver
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const VALUED = new Set(['--modes', '--seeds', '--secs', '--jobs', '--out', '--min']);
const SCENES = argv.filter((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
const scenes = SCENES.length ? SCENES : ['lake', 'road', 'hill', 'nature', 'castle', 'quarry'];
const modes = flag('--modes', 'sandbox,preserve').split(',');
const seeds = flag('--seeds', '1,2,3').split(',').map(Number);
const SECS = +flag('--secs', 1200), JOBS = +flag('--jobs', 4), MIN = flag('--min', null);
const FRAMES = !argv.includes('--noframes'), JSONOUT = argv.includes('--json');
const SHARED = '/mnt/project-files/excavate/buildruns';
const OUT = path.resolve(flag('--out', fs.existsSync(path.dirname(SHARED)) ? SHARED : path.join(GAME, 'buildruns')));
if (FRAMES) fs.mkdirSync(OUT, { recursive: true });
const TMP = fs.mkdtempSync(path.join((await import('os')).tmpdir(), 'excavate-buildrun-'));
const jobs = [];
for (const sc of scenes) for (const md of modes) for (const sd of seeds) jobs.push({ sc, md, sd });
const one = (j) => new Promise((done) => {
  const base = `${j.sc}-${j.md}-${j.sd}`, outf = path.join(TMP, base + '.json'), frf = FRAMES ? path.join(OUT, base + '.png') : '-';
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/buildrun.mjs'), '--one', j.md, j.sc, String(j.sd), String(SECS), outf, frf],
    { cwd: GAME, env: { ...process.env, GAME } });
  let err = '';
  ch.stdout.on('data', () => {}); ch.stderr.on('data', (b) => { err += b; if (err.length > 20000) err = err.slice(-8000); });
  ch.on('close', () => {
    let o; try { o = JSON.parse(fs.readFileSync(outf, 'utf8')); } catch { o = { mode: j.md, scene: j.sc, seed: j.sd, err: err.slice(-1500) || 'no result' }; }
    if (FRAMES && !o.err) o.png = base + '.png';
    done(o);
  });
});
const res = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async () => {
  while (next < jobs.length) {
    const j = jobs[next++];
    const o = await one(j);
    res.push(o);
    if (!JSONOUT) console.log(line(o));
  }
}));
fs.rmSync(TMP, { recursive: true, force: true });
// what is off in a run's (or a scene's) zones: too high (left standing, too shallow), too low (too deep, or never raised),
// never touched (off and within 3 cm of where it began), by zone, biggest first
function offOf(zones) {
  const L = Object.entries(zones).map(([z, e]) => [z, e, e.n - e.ok]).filter(([, , off]) => off > 0).sort((a, b) => b[2] - a[2]);
  if (!L.length) return 'nothing off';
  return L.map(([z, e]) => `${z} ${Math.round((e.n - e.ok) / e.n * 100)}% off: ${[e.high && `${Math.round(e.high / e.n * 100)}% too high`, e.low && `${Math.round(e.low / e.n * 100)}% too low`, e.untouched && `${Math.round(e.untouched / e.n * 100)}% never touched`].filter(Boolean).join(', ')}`).join('; ');
}
function sumZones(list) {
  const out = {};
  for (const o of list) for (const [z, e] of Object.entries(o.zones || {})) { const t = out[z] || (out[z] = { n: 0, ok: 0, high: 0, low: 0, untouched: 0 }); for (const k of Object.keys(t)) t[k] += e[k] || 0; }
  return out;
}
function line(o) {
  if (o.err) return `FAIL build ${o.scene} ${o.mode} ${o.seed}: ${o.err.split('\n').slice(-4).join(' | ')}`;
  const skipped = o.parts.filter((p) => p.state === 'skip').map((p) => p.id + (p.why ? ' (' + p.why + ')' : ''));
  const st = o.stuck.slice(0, 3).map((e) => `${e.who} ${e.secs} s ${e.what}`);
  return `build ${o.scene} ${o.mode} ${o.seed} at ${o.at} turn ${o.turn}: ${o.end === null ? 'never ended' : 'ended ' + o.end + ' s'} (${o.endWhy}), on plan ${o.onPlan}% (was ${o.startOnPlan}%), within 0.25 ${o.near}%` +
    (o.water !== null ? `, water ${o.water}%` : '') + (o.zones ? `\n    off: ${offOf(o.zones)}` : '') + (skipped.length ? `\n    skipped: ${skipped.join(', ')}` : '') + (st.length ? `\n    stuck: ${st.join('; ')}` : '');
}
res.sort((a, b) => (a.scene + a.mode + a.seed).localeCompare(b.scene + b.mode + b.seed));
const ok = res.filter((o) => !o.err);
const mean = (k, f = () => true) => { const v = ok.filter(f).map((o) => o[k]).filter((x) => x !== null); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
const summary = {
  runs: res.length, failed: res.length - ok.length, ended: ok.filter((o) => o.end !== null).length,
  onPlan: mean('onPlan'), startOnPlan: mean('startOnPlan'), end: mean('end', (o) => o.end !== null),
  byScene: Object.fromEntries(scenes.map((s) => [s, { onPlan: mean('onPlan', (o) => o.scene === s), end: mean('end', (o) => o.scene === s && o.end !== null), under80: ok.filter((o) => o.scene === s && o.onPlan < 80).length, off: offOf(sumZones(ok.filter((o) => o.scene === s))) }])),
  byMode: Object.fromEntries(modes.map((m) => [m, { onPlan: mean('onPlan', (o) => o.mode === m), end: mean('end', (o) => o.mode === m && o.end !== null) }])),
};
if (JSONOUT) console.log(JSON.stringify({ summary, runs: res }));
else console.log(`build all: ${summary.ended} of ${summary.runs} ended, on plan ${summary.onPlan}% (was ${summary.startOnPlan}%), mean end ${summary.end} s` +
  Object.entries(summary.byScene).map(([s, v]) => `\n  ${s}: on plan ${v.onPlan}%, ends ${v.end} s, ${v.under80} under 80%; ${v.off}`).join(''));
if (FRAMES) {
  fs.writeFileSync(path.join(OUT, 'runs.json'), JSON.stringify({ when: new Date().toISOString(), summary, runs: res }, null, 1));
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const cards = res.map((o) => o.err ? `<div class="c"><h3>${esc(o.scene)} ${esc(o.mode)} ${o.seed}</h3><p>failed</p></div>` :
    `<div class="c"><h3>${esc(o.scene)}, ${esc(o.mode)}, seed ${o.seed}</h3><img src="${esc(o.png)}" loading="lazy"><p>${o.end === null ? 'Never ended' : 'Ended after ' + Math.round(o.end) + ' s'}: ${esc(o.endWhy)}. On plan ${o.onPlan}% (was ${o.startOnPlan}%).${o.zones ? ' Off: ' + esc(offOf(o.zones)) + '.' : ''}</p>` +
    `<ul>${o.parts.map((p) => `<li>${esc(p.id)}: ${p.state === 'skip' ? 'skipped' : p.state}${p.start !== null ? ' ' + Math.round(p.start) + ' to ' + Math.round(p.end ?? 0) + ' s' : ''}${p.done !== undefined ? ', ' + p.done + '% done' : ''}${p.why ? ' (' + esc(p.why) + ')' : ''}</li>`).join('')}</ul>` +
    (o.stuck.length ? `<p>Stuck: ${o.stuck.slice(0, 4).map((e) => esc(`${e.who} ${e.secs} s, ${e.what}`)).join('; ')}</p>` : '') + `</div>`).join('\n');
  fs.writeFileSync(path.join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Excavate build runs</title><style>body{font:14px system-ui;margin:12px;background:#1b1b1b;color:#ddd}.c{display:inline-block;vertical-align:top;width:540px;margin:8px;background:#262626;padding:8px;border-radius:8px}img{width:100%;image-rendering:pixelated}h3{margin:4px 0}ul{margin:4px 0;padding-left:18px}</style>
<h2>Excavate build runs</h2><p>Each picture is a time-lapse seen from above: the sand and its machines on the left, the plan check on the right (green: within tolerance, orange: too high, blue: too low). ${summary.ended} of ${summary.runs} builds ended; on plan ${summary.onPlan}% on average (was ${summary.startOnPlan}% before the build).</p>
${cards}`);
}
if (MIN !== null && !argv.includes('--gate') && res.some((o) => o.err || o.end === null || o.onPlan < +MIN)) process.exit(1);
// --gate (check.mjs, every push): every run ends, ends at least GATE_ON of its plan on target, and a planned pool holds
// water. Row 77 (coordinator, Dec 16): a build that ends with most of its ground off the card is not finished
if (argv.includes('--gate')) {
  const GATE_ON = +(flag('--min', null) ?? 80);
  const bad = res.filter((o) => o.err || o.end === null || o.onPlan < GATE_ON || (o.water !== null && o.water < 40));
  const why = (o) => o.err ? 'failed to run' : o.end === null ? 'never ended' : o.onPlan < GATE_ON ? `ended ${o.onPlan}% on plan, under ${GATE_ON}%${o.zones ? ' (' + offOf(o.zones) + ')' : ''}` : `water ${o.water}%`;
  console.log(`buildgate: ${res.map((o) => `${o.scene} ${o.mode} ${o.seed} ${o.end === null ? 'never ended' : Math.round(o.end) + ' s'}, ${o.onPlan}% on plan${o.water !== null ? ', water ' + o.water + '%' : ''}`).join('; ')}`);
  for (const o of bad) console.log(`FAIL ${o.scene} ${o.mode} ${o.seed}: ${why(o)}`);
  process.exit(bad.length ? 1 : 0);
}
