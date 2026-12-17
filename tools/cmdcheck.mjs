// Excavate's command delay check (Lane C, row 91, Eddie: "I am noticing quite a delay in a series of actions and
// commands"): how long a machine takes from a child's tap to moving, and which part of that is the crew's route planning.
//   node tools/cmdcheck.mjs [--seeds 1,2] [--json]
// In the sandbox, each machine with a drive is sent by the tap path (input.tapOrder, as a tap does) to a spot 10 to 18 m
// off, four ways:
//   idle   one machine at a time, awake and standing ready
//   all    every machine sent in the same frame (a crew sent off together asks for routes at once)
//   busy   machines in the middle of a painted job (an excavator digging with its truck), sent somewhere else
//   asleep a machine that has dozed off (asleep), sent off
// Per send, sampled every frame (1/60 s):
//   plan   ms until its drive has its route (nav.js legsFor done, or no route needed)
//   move   ms until it reacts: turns 3 degrees or moves 0.3 m (a crawler turns on the spot first)
//   roll   ms until it has moved 0.3 m
//   wait   of that, frames its route plan was held back by the shared route budget (nav.js PLAN_BUDGET)
// Runs inside tools/world/harness.mjs.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const argv = process.argv.slice(2);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (argv[0] === '--one') {
  const [, SEED, OUTF] = argv;
  const seed = +SEED;
  const { boot } = await import(path.join(process.cwd(), 'boot.mjs'));
  const { X, run } = await boot(`?skip=1&seed=${seed}`, { fixedDice: seed * 7919 + 12345 });
  const { Region } = await import(path.join(process.cwd(), 'src/region.js'));
  const { assist } = await import(path.join(process.cwd(), 'src/teamup.js'));
  const S = X.sand;
  if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
  run(1);
  let dice = (seed * 2654435761 + 31) >>> 0;
  const rnd = () => { dice = (dice + 0x6d2b79f5) | 0; let r = Math.imul(dice ^ (dice >>> 15), 1 | dice); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  const ms = X.fleet.filter((m) => m.root && m.goTo && !m.parked && m.kind !== 'crane');
  const F = 1 / 60;
  const goalFor = (m) => {
    const p = m.root.position;
    for (let t = 0; t < 60; t++) {
      const a = rnd() * 6.283, r = 10 + rnd() * 8, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (Math.abs(x) < 24 && Math.abs(z) < 24 && ms.every((o) => o === m || Math.hypot(o.root.position.x - x, o.root.position.z - z) > 4)) return { x, y: 0, z };
    }
    return { x: -p.x * 0.5, y: 0, z: -p.z * 0.5 };
  };
  const send = (m) => { X.select(m); const g = goalFor(m), ok = X.input.tapOrder(m, g); X.select(null); return ok ? { m, g, p0: m.root.position.clone(), h0: m.heading || 0, plan: null, move: null, turn: null, wait: 0, f: 0 } : null; };
  // frame by frame until each has moved (or 10 s)
  const watch = (sent) => {
    for (let f = 1; f <= 600 && sent.some((s) => s.move === null); f++) {
      run(F);
      for (const s of sent) {
        if (s.move !== null) continue;
        const st = s.m.steps && s.m.steps[0];
        if (s.plan === null && st && st.k === 'drive') {
          if (st.legsDone || st.leg || st.noRoute || st.search || (s.m.steps.length > 1 && s.m.steps[0].leg)) s.plan = Math.round(f * F * 1000);
          else s.wait++;
        }
        if (s.turn === null && Math.abs(Math.atan2(Math.sin((s.m.heading || 0) - s.h0), Math.cos((s.m.heading || 0) - s.h0))) > 0.05) s.turn = Math.round(f * F * 1000);
        if (Math.hypot(s.m.root.position.x - s.p0.x, s.m.root.position.z - s.p0.z) > 0.3) { if (s.turn === null) s.turn = Math.round(f * F * 1000); s.move = Math.round(f * F * 1000); if (s.plan === null) s.plan = s.move; }
      }
    }
    return sent.map((s) => ({ kind: s.m.kind, plan: s.plan, move: s.turn ?? s.move, roll: s.move, wait: Math.round(s.wait * F * 1000), state: s.m.state }));
  };
  const out = { seed, idle: [], all: [], busy: [], asleep: [] };
  // idle: awake and standing ready, one at a time (the others kept from dozing off)
  const awake = () => { for (const m of ms) { m.idle = 0; if (m.wake) m.wake(); } };
  awake(); run(2.5);
  for (const m of ms) { awake(); const s = send(m); if (s) out.idle.push(...watch([s])); run(1); }
  awake(); run(3);
  // all at once
  awake();
  out.all = watch(ms.map(send).filter(Boolean));
  run(8);
  // busy: an excavator digging a strip with a dump truck, sent off 20 s in
  const E = ms.find((m) => m.kind === 'excavator'), T = ms.find((m) => m.kind === 'dumptruck');
  if (E && T) {
    const p = E.root.position, h = E.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
    const reg = new Region(S.size); reg.line(p.x + fx * 3.5, p.z + fz * 3.5, p.x + fx * 9, p.z + fz * 9, 2.2, 0.4);
    X.select(E); X.input.areaOrder(E, reg); X.select(null); assist(E, T);
    run(20);
    out.busy = watch([send(E), send(T)].filter(Boolean));
    run(4);
  }
  // asleep
  const L = ms.find((m) => m.kind === 'loader') || ms[0];
  if (L && L.sleep) { L.sleep(); run(2); }
  else if (L) { L.state = 'asleep'; }
  out.asleep = watch([send(L)].filter(Boolean));
  fs.writeFileSync(OUTF, JSON.stringify(out));
  process.exit(0);
}

const flag = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SEEDS = flag('--seeds', '1,2').split(',').map(Number);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-cmd-'));
const one = (sd) => new Promise((done) => {
  const outf = path.join(TMP, sd + '.json');
  const ch = spawn(process.execPath, [path.join(GAME, 'tools/world/harness.mjs'), path.join(GAME, 'tools/cmdcheck.mjs'), '--one', String(sd), outf], { cwd: GAME, env: process.env });
  let e = '';
  ch.stderr.on('data', (b) => { e += b; }); ch.stdout.on('data', (b) => { e += b; });
  ch.on('close', () => { try { done(JSON.parse(fs.readFileSync(outf, 'utf8'))); } catch { done({ seed: sd, err: e.slice(-1500) }); } });
});
const runs = await Promise.all(SEEDS.map(one));
fs.rmSync(TMP, { recursive: true, force: true });
if (argv.includes('--json')) { console.log(JSON.stringify(runs, null, 1)); process.exit(0); }
const fmt = (a) => a.map((r) => `${r.kind} ${r.move ?? 'never'}${r.wait ? ` (budget ${r.wait})` : ''}`).join(', ');
const sum = (L) => { const v = L.filter((r) => r.move !== null).map((r) => r.move).sort((a, b) => a - b); return v.length ? `median ${v[v.length >> 1]} ms, worst ${v[v.length - 1]} ms, ${L.length - v.length} never moved` : 'none moved'; };
for (const r of runs) {
  if (r.err) { console.log(`FAIL cmd seed ${r.seed}: ${r.err}`); continue; }
  for (const k of ['idle', 'all', 'busy', 'asleep']) console.log(`cmd seed ${r.seed} ${k}: ${sum(r[k])}; ${fmt(r[k])}`);
}
const ok = runs.filter((r) => !r.err);
for (const k of ['idle', 'all', 'busy', 'asleep']) {
  const L = ok.flatMap((r) => r[k]), W = L.map((r) => r.wait);
  console.log(`cmd ${k}: ${sum(L)}; route budget held plans back ${W.filter((w) => w > 0).length} times, ${W.length ? Math.max(...W) : 0} ms at most`);
}
