// Excavate's approach check (Lane C, row 94, Eddie Dec 17 00:04Z: "the angle that a vehicle appraoches a task, make it
// the easiest angle. it seems to take hard sides to start for some rason"). One machine, a strip painted near it (8 m
// by 3 m, any way round, brushed either way along it, as a child would), and the machine sent to work it the way the
// brush is (input.js areaOrder, the job ring's own path). Watched four times a second until it starts work:
//   first     seconds from the brush to the first work: the machine at its first painted spot or pass and working
//             there (a second and a quarter running), or the ground in the strip changed, whichever is first
//   drove     metres driven before that, and how many of them over the painted strip itself
//   turned    how far it turned on the way (degrees, all turning added up)
//   far side  that first work was on the half of the strip away from the machine (across the strip: the lanes or
//             rows beside the brush's way; along it is the brush's own way, which row 16 keeps)
//   node tools/approachcheck.mjs [kinds] [--seeds 1,2,3,4] [--secs 60] [--json] [--max-first S] [--max-far F] [--max-over M]
// Runs inside tools/world/harness.mjs (one child a kind and seed).
// Row 94 (seeds 1-12, 72 runs), main before -> after (src/approach.js, region.js alongStroke):
//   far side 23 of 65 -> 3 of 66; first work 9.6 -> 9.3 s on average (backhoe longest 19.5 -> 15.8 s); drove 9.9 -> 9.4 m
//   Starting at whichever end is nearer as well (against the brush's way, so not done: row 16; dozers would keep it):
//   first work 8.4 s, longest 16.8 s (23.5), drove 8.0 m. Left to Eddie.
// The gate (tools/check.mjs, seeds 1-4): --max-far 0.15 --max-first 11 (main before: far 10 of 23, first 8.9 s; after 0 of
// 23, 8.7 s), and every machine starts.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (argv[0] === '--one') {
  const [, KIND, SEED, SECS, OUTF] = argv;
  const seed = +SEED;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const S = X.sand;
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 9311 + KIND.length * 131) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const m = X.fleet.find((o) => o.kind === KIND && o.root && o.workArea);
  if (!m) { fs.writeFileSync(OUTF, JSON.stringify({ kind: KIND, seed, err: 'no ' + KIND })); process.exit(0); }
  const rest = X.fleet.filter((o) => o.root && o !== m);
  rest.forEach((o, i) => { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; o.parked = true; });
  let k = 0;
  for (const toy of (X.extras && X.extras.toys) || []) { if (toy.st !== 'out' || toy.z > 22) continue; toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = S.heightAt(toy.x, toy.z); k++; X.extras.placeToy(toy); }
  // the machine somewhere in the middle, any way round; the strip 7 to 11 m off, any way round, brushed either way
  const mx = (rnd() * 2 - 1) * 6, mz = -4 + (rnd() * 2 - 1) * 6, mh = rnd() * 6.283;
  const bear = rnd() * 6.283, D = 7 + rnd() * 4, cx = mx + Math.sin(bear) * D, cz = mz + Math.cos(bear) * D;
  const rot = rnd() * 6.283, ux = Math.sin(rot), uz = Math.cos(rot), vx = -uz, vz = ux, L = 4, Wd = 1.5;
  const way = rnd() < 0.5 ? 1 : -1;
  m.parked = false; if (m.orders) m.orders.length = 0; if (m.steps) m.steps.length = 0;
  m.root.position.set(mx, 0, mz); m.heading = mh;
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  run(0.5);
  const poly = [[-L, -Wd], [L, -Wd], [L, Wd], [-L, Wd]].map(([a, b]) => ({ x: cx + ux * a + vx * b, z: cz + uz * a + vz * b }));
  const { Region } = await import(path.join(process.cwd(), 'src/region.js'));
  const reg = Region.from(poly, S.size);
  // the brush began 0.3 m in from one end, on the middle line (a child's stroke down the strip), and went its length
  const sx = cx - ux * way * (L - 0.3), sz = cz - uz * way * (L - 0.3), ex = cx + ux * way * (L - 0.3), ez = cz + uz * way * (L - 0.3);
  reg.stroke = { x: sx, z: sz, base: S.heightAt(sx, sz), dx: ux * way, dz: uz * way, ex, ez };
  const cells = reg.list.slice(), h0 = cells.map((c) => S.heightAt(reg.cx(c), reg.cz(c)));
  const p0 = { x: m.root.position.x, z: m.root.position.z }, h00 = m.heading;
  const ok = X.input.areaOrder(m, reg);
  if (process.env.TRACE) console.error(`machine ${p0.x.toFixed(1)},${p0.z.toFixed(1)} h ${Math.round(h00*57.3)}; strip mid ${cx.toFixed(1)},${cz.toFixed(1)} way ${Math.round(Math.atan2(ux*way,uz*way)*57.3)} start ${sx.toFixed(1)},${sz.toFixed(1)} -> ${reg.stroke.x.toFixed(1)},${reg.stroke.z.toFixed(1)} near ${reg.stroke.near}; orders ${(m.orders||[]).slice(0,4).map((o)=>o.x.toFixed(1)+','+o.z.toFixed(1)+(o.to?'>'+o.to.x.toFixed(1)+','+o.to.z.toFixed(1):'')).join(' ')}`);
  const out = { kind: KIND, seed, ok: !!ok, first: -1, drove: 0, over: 0, turned: 0, far: null, near: null, at: null, from: [+p0.x.toFixed(1), +p0.z.toFixed(1)] };
  // which side across the strip the machine starts on (v), and the strip's middle across: the near half is that side
  const side = Math.sign((p0.x - cx) * vx + (p0.z - cz) * vz) || 1;
  const inStrip = (x, z) => Math.abs((x - cx) * ux + (z - cz) * uz) <= L && Math.abs((x - cx) * vx + (z - cz) * vz) <= Wd;
  let lx = p0.x, lz = p0.z, lh = h00;
  const DT = 0.25;
  let wk = -1, wx = 0, wz = 0;
  for (let t = 0; ok && t < +SECS; t += DT) {
    run(DT);
    if (process.env.TRACE && Math.abs(t * 4 - Math.round(t)*4) < 0.01) console.error(`t ${t.toFixed(0)} ${m.root.position.x.toFixed(1)},${m.root.position.z.toFixed(1)} h ${Math.round((m.heading||0)*57.3)} state ${m.state} steps ${(m.steps || []).map((q) => q.k + (q.rev ? '<' : '') + (q.route ? 'r' : '') + (q.x !== undefined ? '@' + q.x.toFixed(1) + ',' + q.z.toFixed(1) : '')).join(' ')}`);
    const p = m.root.position, d = Math.hypot(p.x - lx, p.z - lz);
    out.drove += d; if (inStrip((p.x + lx) / 2, (p.z + lz) / 2)) out.over += d;
    let e = (m.heading || 0) - lh; while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI;
    out.turned += Math.abs(e) * 180 / Math.PI;
    lx = p.x; lz = p.z; lh = m.heading || 0;
    // working: at its first painted spot or pass (a step that is not just driving there) for a second and a quarter
    // running (the quick blade or bucket moves as it sets off are not it), or the ground in the strip changed
    const T = m.target, onJob = m.state === 'working' && T && T.area;
    if (onJob) { if (wk < 0) { wk = t; wx = T.x; wz = T.z; } } else wk = -1;
    let best = 0, bi = -1;
    for (let i = 0; i < cells.length; i++) { const dh = Math.abs(S.heightAt(reg.cx(cells[i]), reg.cz(cells[i])) - h0[i]); if (dh > best) { best = dh; bi = i; } }
    if (best > 0.03 || (wk >= 0 && t - wk >= 1.25)) {
      const dug = !(wk >= 0 && t - wk >= 1.25);
      out.first = +(dug ? t : wk).toFixed(2);
      const x = dug ? reg.cx(cells[bi]) : wx, z = dug ? reg.cz(cells[bi]) : wz, b = (x - cx) * vx + (z - cz) * vz;
      out.at = [+x.toFixed(1), +z.toFixed(1)];
      out.far = Math.abs(b) > 0.35 && Math.sign(b) !== side;
      out.near = Math.abs(b) > 0.35 && Math.sign(b) === side;
      break;
    }
  }
  out.drove = +out.drove.toFixed(1); out.over = +out.over.toFixed(1); out.turned = Math.round(out.turned);
  fs.writeFileSync(OUTF, JSON.stringify(out));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const KINDS = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] || '').startsWith('--'));
const kinds = KINDS.length ? KINDS : ['excavator', 'bulldozer', 'loader', 'skidsteer', 'backhoe', 'grader'];
const SEEDS = flag('--seeds', '1,2,3,4').split(',').map(Number), SECS = +flag('--secs', 60);
const MAXF = flag('--max-first', null), MAXFAR = flag('--max-far', null), MAXO = flag('--max-over', null);
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-approach-'));
const harness = path.join(GAME, 'tools/world/harness.mjs');
const one = (kind, seed) => new Promise((done) => {
  const outf = path.join(RUN, `${kind}-${seed}.json`);
  const ch = spawn(process.execPath, [harness, path.join(GAME, 'tools/approachcheck.mjs'), '--one', kind, String(seed), String(SECS), outf], { cwd: GAME, env: process.env });
  let err = '';
  ch.stderr.on('data', (b) => { err += b; }); ch.stdout.on('data', (b) => { err += b; });
  ch.on('close', () => { try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ kind, seed, err: err.slice(-1500) }); } });
});
const todo = [];
for (const k of kinds) for (const s of SEEDS) todo.push([k, s]);
const res = [], PAR = Math.max(1, Math.min(+(process.env.PAR || os.cpus().length), 8));
await Promise.all(Array.from({ length: PAR }, async () => { while (todo.length) { const [k, s] = todo.shift(); res.push(await one(k, s)); } }));
let bad = false;
const sum = {};
for (const r of res.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.seed - b.seed))) {
  if (r.err) { console.log(`${r.kind} seed ${r.seed}: did not run\n${r.err}`); bad = true; continue; }
  if (argv.includes('--each')) console.log(`${r.kind} seed ${r.seed}: ${r.first >= 0 ? `first work ${r.first} s` : 'never started'}; drove ${r.drove} m (${r.over} over the strip), turned ${r.turned} deg; ${r.far ? 'far side' : r.near ? 'near side' : 'middle'} from ${r.from} at ${r.at}`);
  const S = sum[r.kind] || (sum[r.kind] = { n: 0, done: 0, first: 0, worst: 0, drove: 0, over: 0, turned: 0, far: 0, sides: 0 });
  S.n++; if (r.first >= 0) { S.done++; S.first += r.first; S.worst = Math.max(S.worst, r.first); }
  S.drove += r.drove; S.over += r.over; S.turned += r.turned; if (r.far) S.far++; if (r.far || r.near) S.sides++;
}
const T = { n: 0, done: 0, first: 0, worst: 0, drove: 0, over: 0, turned: 0, far: 0, sides: 0 };
for (const [k, S] of Object.entries(sum)) {
  console.log(`${k}: ${S.done} of ${S.n} started; first work ${(S.first / Math.max(1, S.done)).toFixed(1)} s on average (longest ${S.worst.toFixed(1)}); drove ${(S.drove / S.n).toFixed(1)} m (${(S.over / S.n).toFixed(1)} over the strip); turned ${Math.round(S.turned / S.n)} deg; far side ${S.far} of ${S.sides}`);
  for (const q of Object.keys(T)) T[q] = q === 'worst' ? Math.max(T[q], S[q]) : T[q] + S[q];
}
console.log(`all: ${T.done} of ${T.n} started; first work ${(T.first / Math.max(1, T.done)).toFixed(1)} s on average (longest ${T.worst.toFixed(1)}); drove ${(T.drove / T.n).toFixed(1)} m (${(T.over / T.n).toFixed(1)} over the strip); turned ${Math.round(T.turned / T.n)} deg; far side ${T.far} of ${T.sides}`);
if (T.done < T.n) { console.log(`FAIL: ${T.n - T.done} never started`); bad = true; }
if (MAXF !== null && T.first / Math.max(1, T.done) > +MAXF) { console.log(`FAIL: first work ${(T.first / T.done).toFixed(1)} s on average (most ${MAXF})`); bad = true; }
if (MAXFAR !== null && T.far > +MAXFAR * T.sides) { console.log(`FAIL: far side ${T.far} of ${T.sides} (most ${MAXFAR})`); bad = true; }
if (MAXO !== null && T.over / T.n > +MAXO) { console.log(`FAIL: drove ${(T.over / T.n).toFixed(1)} m over the strip on average before starting (most ${MAXO})`); bad = true; }
if (argv.includes('--json')) console.log(JSON.stringify(res));
process.exit(bad ? 1 : 0);
