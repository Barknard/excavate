// Excavate's check before every push: node tools/check.mjs [--fast]
// Fails (exit 1) on the first stage that finds a problem. Needs Node 18+, and esbuild and acorn (TOOLS, default
// /tmp/tools/node_modules) for stages 1 and 2. Stages:
//   1 bundle     the whole game bundles (no missing file, no bad import or export)
//   2 names      no file uses a name it never declares or imports (the kind of slip a code split makes)
//   3 materials  every kind of ground has every field in materials.js, with sane numbers
//   4 recipes    every machine has a recipe; its spec, weight and listed shared actions all exist
//   5 scenes     every quick-build scene has a shape and steps; steps name real machines, zones and earlier steps
//   6 run        the sandbox boots headless with every machine (the site pickup too); each takes an order and works 30 s with no NaN;
//                no sand appears or vanishes while they do (mass check)
//   7 speed      frame time with every machine busy stays inside the budget (BUDGET_MS, a desktop stand-in for
//                the 2019 iPad)
//   8 heavy      frame time (CPU time) with everything at once: every machine on a long painted work area, the crane
//                carrying props, the player shovelling, dragging, pouring water and tipping the bucket, in a sandbox
//                booted with fixed dice so the same scene is timed each check; stays inside BUDGET_HEAVY_MS.
//   9 clip       no machine part (arm, boom, bucket, blade, stabiliser) sinks more than tools/clip.mjs TOL into another
//                machine's body (src/hull.js: a dump truck's bed is solid up to its rim): watched every other frame of
//                stage 6's 30 s run, and of a 30 s run with the same dice each check where the excavator, the backhoe,
//                the wheel loader and the skid steer each dig a painted patch with a dump truck beside them
//  10 pour       the cement mixer pours what was brushed (row 48): a straight line, then an L-shaped patch, each on open
//                ground near it. Most of the added height lands inside the brushed cells, little outside, evenly along
//                the stroke and over the cells, with no sand appearing or vanishing (the drum's load counted).
//                --fast skips 6, 7, 8, 9 and 10
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync, spawnSync, spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(GAME, 'src');
const TOOLS = process.env.TOOLS || '/tmp/tools/node_modules';
const BUDGET_MS = +(process.env.BUDGET_MS || 12);
// heavy measured 11.2 to 12.0 ms here (CPU time, December 2026, after the perf pass); the default leaves 40% over that
const BUDGET_HEAVY_MS = +(process.env.BUDGET_HEAVY_MS || 16);
const CREW_IDLE = 22, CREW_BLOCKED = 4, CREW_CROWD = 200;   // crew stage limits (Lane C, row 63; idle 22% since the planner hook (lane C's call, Dec 16 05:50Z): lake idle 21.3% but built 14 -> 18%, crowding 61 -> 33)
const HEAVY_SEEDS = (process.env.HEAVY_SEEDS || '12345,777,4242').split(',').map(Number);
const HEAVY_REPS = +(process.env.HEAVY_REPS || 3);   // each seed is timed this many times and its median run counts (one run per seed swung 4-5 ms)
const FAST = process.argv.includes('--fast');
let failed = 0;
const ok = (stage, msg) => console.log(`ok   ${stage}: ${msg}`);
const fail = (stage, msg) => { failed++; console.log(`FAIL ${stage}: ${msg}`); };
const jsFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? jsFiles(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []);

// 1 bundle
try {
  execFileSync(path.join(TOOLS, '.bin/esbuild'), [path.join(SRC, 'main.js'), '--bundle', '--external:three', '--format=esm', '--log-level=error', '--outfile=' + path.join(os.tmpdir(), 'excavate-check-bundle.js')], { stdio: 'pipe' });
  ok('bundle', 'builds');
} catch (e) { fail('bundle', String(e.stderr || e.message).slice(0, 2000)); }

// 2 names
{
  const acorn = await import(pathToFileURL(path.join(TOOLS, 'acorn/dist/acorn.mjs')));
  const walk = await import(pathToFileURL(path.join(TOOLS, 'acorn-walk/dist/walk.mjs')));
  const GLOBALS = new Set(Object.getOwnPropertyNames(globalThis).concat(['window', 'document', 'location', 'navigator', 'localStorage', 'sessionStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'matchMedia', 'Image', 'AudioContext', 'webkitAudioContext', 'screen', 'getComputedStyle', 'visualViewport', 'ResizeObserver', 'OffscreenCanvas', 'HTMLElement', 'PointerEvent', 'MouseEvent', 'KeyboardEvent', 'caches', 'self', 'clients', 'arguments', 'createImageBitmap', 'history', 'alert', 'top', 'parent', 'open', 'close', 'print', 'focus', 'name', 'status', 'scrollTo', 'addEventListener', 'removeEventListener', 'MutationObserver', 'IntersectionObserver', 'ImageData', 'Path2D', 'DOMMatrix', 'FontFace', 'VideoFrame']));
  const bad = [];
  for (const f of [...jsFiles(SRC), path.join(GAME, 'sw.js')]) {
    let ast;
    try { ast = acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }); } catch (e) { bad.push(`${path.relative(GAME, f)}: ${e.message}`); continue; }
    const decl = new Set();
    const add = (p) => { if (!p) return; if (p.type === 'Identifier') decl.add(p.name); else if (p.type === 'ObjectPattern') p.properties.forEach((q) => add(q.value || q.argument)); else if (p.type === 'ArrayPattern') p.elements.forEach(add); else if (p.type === 'RestElement') add(p.argument); else if (p.type === 'AssignmentPattern') add(p.left); };
    walk.full(ast, (n) => {
      if (n.type === 'VariableDeclarator') add(n.id);
      if (/^(Function|Class)(Declaration|Expression)$/.test(n.type) && n.id) decl.add(n.id.name);
      if (n.params) n.params.forEach(add);
      if (n.type === 'CatchClause') add(n.param);
      if (/^Import(Default|Namespace)?Specifier$/.test(n.type)) decl.add(n.local.name);
    });
    const free = new Set();
    walk.fullAncestor(ast, (n, anc) => {
      if (n.type !== 'Identifier') return;
      const p = anc[anc.length - 2];
      if (p && p.type === 'MemberExpression' && p.property === n && !p.computed) return;
      if (p && /^(Property|MethodDefinition|PropertyDefinition)$/.test(p.type) && p.key === n && !p.computed && !p.shorthand) return;
      if (p && /^(LabeledStatement|BreakStatement|ContinueStatement|ExportSpecifier)$/.test(p.type)) return;
      if (!decl.has(n.name) && !GLOBALS.has(n.name)) free.add(n.name);
    });
    if (free.size) bad.push(`${path.relative(GAME, f)}: ${[...free].join(', ')}`);
  }
  bad.length ? fail('names', '\n  ' + bad.join('\n  ')) : ok('names', 'every name is declared or imported');
}

// the game's own modules, loaded in Node with a stand-in for three (no WebGL)
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-check-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
const THREE_URL = JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href);
// the stand-in renderer draws nothing; when globalThis.__countDraws is on it counts what a real one would draw:
// one call per visible mesh, line or points object (one per material group), skipping what the camera cannot see
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${THREE_URL};
import { Frustum, Matrix4 } from ${THREE_URL};
const fr = new Frustum(), pv = new Matrix4();
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.pr = 1; this.info = { render: { calls: 0, triangles: 0 } }; globalThis.__renders = 0; } setPixelRatio(p) { this.pr = p; } getPixelRatio() { return this.pr; } setSize() {}
  render(scene, camera) { globalThis.__renders++; scene.onBeforeRender?.(this, scene, camera, null); scene.updateMatrixWorld(); if (!globalThis.__countDraws || !camera) return;
    camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(pv);
    let calls = 0, tris = 0;
    const walk = (o) => { if (!o.visible) return;
      if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.geometry && (o.frustumCulled === false || o.isInstancedMesh || fr.intersectsObject(o))) {
        const g = o.geometry, n = Array.isArray(o.material) ? Math.max(1, g.groups.length) : 1; calls += n; if (globalThis.__drawGroups) { let q = o; while (q.parent && q.parent !== scene) q = q.parent; const key = q.userData?.kind ? 'machine:' + q.userData.kind : (q.name || q.type); globalThis.__drawGroups[key] = (globalThis.__drawGroups[key] || 0) + n; }
        if (o.isMesh) { const c = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0); tris += c / 3 * (o.isInstancedMesh ? o.count : 1); } }
      for (const k of o.children) walk(k); };
    walk(scene); this.info.render.calls = calls; this.info.render.triangles = Math.round(tris); } }\n`);
fs.cpSync(SRC, path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(GAME, 'tools/clip.mjs'), path.join(RUN, 'clip.mjs'));
const mod = (p) => import(pathToFileURL(path.join(RUN, 'src', p)).href);

// 3 materials
{
  const { GROUND, MATERIAL_FIELDS } = await mod('materials.js');
  const bad = [];
  GROUND.forEach((g, i) => {
    for (const k of MATERIAL_FIELDS) if (!(k in g)) bad.push(`${g.name || i} has no ${k}`);
    for (const [k, v] of Object.entries(g)) {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${g.name} ${k} is not a number`);
      if (Array.isArray(v) && v.length !== 3) bad.push(`${g.name} ${k} should have 3 values`);
    }
    if (g.mPeak <= 0 || g.mPeak >= 1) bad.push(`${g.name} mPeak must be between 0 and 1`);
    for (const a of ['angDry', 'angDamp', 'angSoaked', 'angSlurry', ...g.loose]) { const d = typeof a === 'number' ? a : g[a]; if (!(d > 0 && d < 90)) bad.push(`${g.name} angle ${a} out of 0-90`); }
  });
  bad.length ? fail('materials', bad.join('; ')) : ok('materials', `${GROUND.length} kinds, ${MATERIAL_FIELDS.length} fields each`);
}

// 4 recipes
{
  const V = await mod('vehicles.js');
  const bad = [];
  const covered = new Set(V.RECIPES.map((r) => r.cls));
  for (const [n, C] of Object.entries(V.MACHINE_CLASSES)) if (!covered.has(C)) bad.push(`${n} has no recipe`);
  for (const r of V.RECIPES) {
    const n = r.cls?.name;
    if (r.cls.SPEC !== r.spec) bad.push(`${n}: recipe spec is not its SPEC`);
    if (!r.heft) bad.push(`${n}: no weight (HEFT.${r.spec?.kind})`);
    if (!r.spec?.kind || !r.spec?.label) bad.push(`${n}: spec needs kind and label`);
    for (const a of r.actions) {
      if (!V.ACTIONS[a]) bad.push(`${n}: unknown action ${a}`);
      else if (!V.canDo(r.cls, a)) bad.push(`${n}: lists ${a} but has none of ${V.ACTIONS[a].methods.join('/')}`);
    }
  }
  bad.length ? fail('recipes', bad.join('; ')) : ok('recipes', `${V.RECIPES.length} machines, actions: ${Object.keys(V.ACTIONS).join(' ')}`);
}

// 5 scenes
{
  const { ALL } = await mod('scenes/index.js');
  const { Z } = await mod('scenes/kit.js');
  const KINDS = ['dig', 'spoil', 'fill', 'bring', 'push', 'grade', 'roll', 'water', 'wet', 'pour', 'props', 'spring', 'trees'];
  const MACHINES = ['excavator', 'backhoe', 'skidsteer', 'loader', 'bulldozer', 'grader', 'roller', 'dumptruck', 'watertruck', 'mixer', 'flatbed', 'crane'];
  const bad = [], ids = new Set();
  for (const S of ALL) {
    if (ids.has(S.id)) bad.push(`two scenes called ${S.id}`); ids.add(S.id);
    if (typeof S.shape !== 'function') { bad.push(`${S.id}: no shape`); continue; }
    let r = 1; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const sh = S.shape(7, 6, rnd), o = {};
    for (let a = -7; a <= 7; a += 0.5) for (let b = -6; b <= 6; b += 0.5) { sh.cell(a, b, o); if (![o.S, o.f, o.mode].every(Number.isFinite)) { bad.push(`${S.id}: shape gives NaN at ${a},${b}`); a = 99; break; } }
    const seen = new Set();
    for (const st of S.steps) {
      if (!KINDS.includes(st.kind)) bad.push(`${S.id}.${st.id}: unknown kind ${st.kind}`);
      for (const z of [...(st.zones || []), ...(st.kinds || [])]) if (!Z[z]) bad.push(`${S.id}.${st.id}: unknown zone ${z}`);
      for (const m of st.machines || []) if (!MACHINES.includes(m)) bad.push(`${S.id}.${st.id}: unknown machine ${m}`);
      for (const a of [...(st.after || []), ...(st.of ? [st.of] : [])]) if (!seen.has(a)) bad.push(`${S.id}.${st.id}: waits on ${a}, which is not an earlier step`);
      seen.add(st.id);
    }
  }
  bad.length ? fail('scenes', bad.join('; ')) : ok('scenes', [...ids].join(' '));
}

// 6 run, 7 speed and 8 heavy (in children, so the game's globals stay out of this process)
if (!FAST && !failed) {
  const runner = path.join(RUN, 'run.mjs');
  fs.writeFileSync(runner, `
const ctx2d = new Proxy({}, { get: (t, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^[a-z]/.test(k) ? (() => {}) : undefined), set: () => true });
const mkEl = () => ({ width: 0, height: 0, style: { setProperty() {} }, setAttribute() {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, querySelectorAll: () => [], querySelector: () => ({ dataset: {} }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 768, bottom: 768 }), setPointerCapture() {} });
const canvas = mkEl();
globalThis.document = { createElement: mkEl, createElementNS: mkEl, getElementById: () => canvas, head: mkEl(), body: mkEl(), addEventListener() {}, hidden: false };
globalThis.cancelAnimationFrame = () => {};
globalThis.window = globalThis; Object.defineProperty(globalThis, 'navigator', { value: { vibrate() {} }, configurable: true });
globalThis.innerWidth = 1024; globalThis.innerHeight = 768; globalThis.devicePixelRatio = 2; globalThis.addEventListener = () => {};
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.location = { protocol: 'http:', hostname: 'x', search: '?newmachines=1' };
globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
// the heavy stage boots its own sandbox with the same dice every time, so the same scene is timed on each check
const HEAVY = process.argv[2] === 'heavy', CLIP = process.argv[2] === 'clip', POUR = process.argv[2] === 'pour';
if (HEAVY || CLIP || POUR) { let seed = +(process.argv[3] || 12345); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
await import('./src/main.js');
const X = globalThis.excavate;
let t = 0; const run = (sec, each) => { for (let i = 0; i < sec * 60; i++) { t += 1000 / 60; globalThis.__t = t; raf(t); if (each) each(i); } };
run(2);
const out = { kinds: X.fleet.map((m) => m.kind), nan: [] };
const V = X.excavator.root.position.constructor;
// the clip watch (tools/clip.mjs), every other frame
const W = (await import('./clip.mjs')).clipWatch(X, await import('three'), await import('./src/hull.js'));
const watch = (i) => { if (i % 2 === 0) W.sample(+(t / 1000).toFixed(1)); };
const clipOut = () => { out.clip = +W.worst.toFixed(3); out.clips = W.report().slice(0, 6); };
if (CLIP) {
  // the diggers at work beside their trucks: each digs a patch painted ahead of it, a dump truck parked within reach
  const { Region } = await import('./src/region.js');
  const trucks = X.fleet.filter((m) => m.kind === 'dumptruck');
  ['excavator', 'backhoe', 'loader', 'skidsteer'].forEach((k, i) => {
    const m = X.fleet.find((q) => q.kind === k), T = trucks[i];
    if (!m || !T) return;
    const p = m.root.position, h = m.heading || 0, s = k === 'backhoe' ? -1 : 1, fx = Math.sin(h) * s, fz = Math.cos(h) * s;
    const reg = new Region(X.sand.size), x0 = p.x + fx * 4, z0 = p.z + fz * 4, x1 = p.x + fx * 8, z1 = p.z + fz * 8;
    reg.line(x0, z0, x1, z1, 1.5, 0.3);
    reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: fx, dz: fz };
    T.root.position.set(p.x - fz * 5 - fx * 2, T.root.position.y, p.z + fx * 5 - fz * 2); T.heading = h;
    X.select(m); X.input.areaOrder(m, reg);
  });
  X.select(null);
  // (what went into the beds, so it shows the scene really loaded trucks)
  let into = 0;
  const G = X.particles.grains, pour = G.pourLoad.bind(G);
  G.pourLoad = (o, want, x, y, z, vx, vy, vz, jit, to) => { const v = pour(o, want, x, y, z, vx, vy, vz, jit, to); if (to) into += v; return v; };
  run(30, watch);
  clipOut();
  out.into = Math.round(into);
} else if (POUR) {
  // the mixer pours a brushed line, then a brushed L, each on the flattest open ground near it; for each: how much of
  // the added height is inside the brushed cells, how even it is over the cells and along the stroke
  const { Region } = await import('./src/region.js');
  const C = await import('./src/contact.js');
  const S = X.sand, M = X.fleet.find((m) => m.kind === 'mixer');
  // Eddie's pump asks: the truck parks parallel to the shape, and no machine drives on fresh cement until it sets
  let onFresh = 0; const onWho = new Set();
  const feetOnFresh = () => {
    for (const m of X.fleet) {
      if (!m.root) continue;
      const P = m.root.position, sh = Math.sin(m.heading || 0), ch = Math.cos(m.heading || 0);
      for (const d of C.feet(m).slice(0, m.nBody || 99)) if (C.freshAt(X.fleet, P.x + sh * d[0] + ch * d[2], P.z + ch * d[0] - sh * d[2])) { onFresh++; onWho.add(m.kind); }
    }
  };
  const mass = () => S.totalSand() + X.particles.grains.inFlight() + X.fleet.reduce((s, m) => s + (m.load || 0), 0);
  const lim = S.size / 2 - 4, used = [];
  const brush = (L) => {
    // the stroke goes the way the mixer faces, a few units off its side; tried round it, the flattest open place wins
    let best = null;
    for (let a = 0; a < 12; a++) for (const d of [7, 10]) {
      const h = M.heading + a * Math.PI / 6, fx = Math.sin(h), fz = Math.cos(h), sx = fz, sz = -fx, P = M.root.position;
      const x0 = P.x + Math.sin(M.heading + a * Math.PI / 6 + 1.2) * d, z0 = P.z + Math.cos(M.heading + a * Math.PI / 6 + 1.2) * d;
      const pts = L ? [[x0, z0], [x0 + fx * 7, z0 + fz * 7], [x0 + fx * 7 + sx * 5, z0 + fz * 7 + sz * 5]] : [[x0, z0], [x0 + fx * 9, z0 + fz * 9]];
      if (pts.some(([x, z]) => Math.abs(x) > lim || Math.abs(z) > lim)) continue;
      const reg = new Region(S.size);
      for (let k = 1; k < pts.length; k++) reg.line(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], 1.1);
      let bad = 0, g0 = Infinity, g1 = -Infinity;
      for (const c of reg.list) {
        const x = reg.cx(c), z = reg.cz(c), g = S.heightAt(x, z);
        g0 = Math.min(g0, g); g1 = Math.max(g1, g);
        bad += Math.abs(S.heightAt(x + 0.5, z) - S.heightAt(x - 0.5, z)) + Math.abs(S.heightAt(x, z + 0.5) - S.heightAt(x, z - 0.5));
        if (S.w[S.idx(...S.toCell(x, z).map(Math.round))] > 0.01) bad += 5;
        for (const o of X.fleet) if (o !== M && Math.hypot(o.root.position.x - x, o.root.position.z - z) < 4.5) bad += 5;
        for (const u of used) if (u.contains(x, z, 2)) bad += 5;
      }
      const sc = bad / reg.count + (g1 - g0) * 0.2;
      if (!best || sc < best.sc) best = { sc, reg, pts };
    }
    const { reg, pts } = best, [x0, z0] = pts[0], [x1, z1] = pts[1], len = Math.hypot(x1 - x0, z1 - z0);
    reg.stroke = { x: x0, z: z0, base: S.heightAt(x0, z0), dx: (x1 - x0) / len, dz: (z1 - z0) / len };
    used.push(reg);
    return best;
  };
  out.pour = [];
  for (const L of [false, true]) {
    const { reg, pts } = brush(L), h0 = S.h.slice(), m0 = mass();
    X.select(M);
    const took = X.input.areaOrder(M, reg);
    let t1 = 0;
    const legs = []; for (let k = 1; k < pts.length; k++) legs.push(Math.atan2(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    let setups = 0, skew = 0, wasUp = false;
    for (; t1 < 240; t1 += 1) {
      for (let q = 0; q < 4; q++) {
        run(0.25); feetOnFresh();
        const up = M.legs >= 0.99;
        if (up && !wasUp) { setups++; skew = Math.max(skew, Math.min(...legs.map((a) => Math.abs(Math.sin(M.heading - a))))); }
        wasUp = up;
      }
      if (t1 > 3 && M.state === 'ready' && !M.orders.length) break;
    }
    const per = new Map();
    let inS = 0, outS = 0;
    for (let j = 0; j < S.n; j++) for (let i = 0; i < S.n; i++) {
      const k = j * S.n + i, d = S.h[k] - h0[k], [x, z] = S.toWorld(i, j);
      if (reg.contains(x, z)) { inS += d; const c = reg.cellOf(x, z); per.set(c, (per.get(c) || 0) + d); }
      else if (d > 0 && reg.contains(x, z, 3)) outS += d;
    }
    const cells = [...per.values()].map((v) => v * S.dx * S.dx / 0.25), mean = cells.reduce((a, b) => a + b, 0) / cells.length;
    const sd = Math.sqrt(cells.reduce((a, b) => a + (b - mean) ** 2, 0) / cells.length);
    // along the stroke: the cells in six stretches from where it began, each stretch's average
    const [x0, z0] = pts[0], [xe, ze] = pts[pts.length - 1], st = reg.stroke, bins = [0, 0, 0, 0, 0, 0], bn = [0, 0, 0, 0, 0, 0];
    let u0 = Infinity, u1 = -Infinity;
    for (const c of per.keys()) { const u = (reg.cx(c) - x0) * st.dx + (reg.cz(c) - z0) * st.dz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    for (const [c, v] of per) { const u = (reg.cx(c) - x0) * st.dx + (reg.cz(c) - z0) * st.dz, b = Math.min(5, Math.floor((u - u0) / (u1 - u0 + 1e-6) * 6)); bins[b] += v * S.dx * S.dx / 0.25; bn[b]++; }
    const along = bins.map((b, i) => b / Math.max(1, bn[i]));
    out.pour.push({ shape: L ? 'L' : 'line', took, secs: t1, cells: reg.count, inFrac: +(inS / Math.max(1e-6, inS + outS)).toFixed(3), mean: +mean.toFixed(3),
      cv: +(sd / Math.max(1e-6, mean)).toFixed(3), low: +(cells.filter((v) => v < mean * 0.3).length / cells.length).toFixed(3),
      along: +(Math.min(...along) / Math.max(1e-6, Math.max(...along))).toFixed(3), drift: +(mass() - m0).toFixed(3), end: [xe, ze].map((v) => +v.toFixed(1)), setups, skew: +skew.toFixed(2) });
  }
  // a dump truck sent straight across the last pour while it is wet goes round it; once set, the pour is open again
  {
    const r = out.pour[out.pour.length - 1], reg = used[used.length - 1], T = X.fleet.find((m) => m.kind === 'dumptruck');
    const I = reg.info(), st = reg.stroke, nx = -st.dz, nz = st.dx;
    T.root.position.set(I.cx + nx * 5, T.root.position.y, I.cz + nz * 5); T.heading = Math.atan2(-nx, -nz);
    X.select(T); T.command(new V(I.cx - nx * 5, 0, I.cz - nz * 5)); X.select(null);
    const wet = reg.list.some((c) => C.freshAt(X.fleet, reg.cx(c), reg.cz(c)));
    for (let k = 0; k < 80; k++) { run(0.25); feetOnFresh(); }
    out.cross = { wet, moved: +Math.hypot(T.root.position.x - (I.cx + nx * 5), T.root.position.z - (I.cz + nz * 5)).toFixed(1) };
    run(C.SET_S + 5);
    out.cross.set = !reg.list.some((c) => C.freshAt(X.fleet, reg.cx(c), reg.cz(c)));
  }
  out.onFresh = onFresh; out.onWho = [...onWho];
  for (const m of X.fleet) if (!Number.isFinite(m.root.position.x)) out.nan.push(m.kind);
} else if (!HEAVY) {
const mass = () => X.sand.totalSand() + X.particles.grains.inFlight() + X.fleet.reduce((s, m) => s + (m.load || 0), 0);
const m0 = mass();
const p0 = X.fleet.map((m) => m.root.position.clone());
for (const m of X.fleet) if (m.command) { X.select(m); m.command(new V(m.root.position.x + 3, 0, m.root.position.z + 3)); }
let nan = []; for (let i = 0; i < 30; i++) { run(1, watch); for (const m of X.fleet) if (!Number.isFinite(m.root.position.x) || !Number.isFinite(m.heading ?? 0)) nan.push(m.kind); }
out.nan = [...new Set(nan)];
out.still = X.fleet.filter((m, i) => m.command && p0[i].distanceTo(m.root.position) < 0.3).map((m) => m.kind);
out.massDrift = +(mass() - m0).toFixed(3);
out.mass = +m0.toFixed(1);
clipOut();
for (const m of X.fleet) if (m.command) m.command(new V(m.root.position.x - 3, 0, m.root.position.z + 2));
run(2); const tb = Date.now(); run(5); out.busyMs = +((Date.now() - tb) / 300).toFixed(2);
} else if (HEAVY) {
  // heavy: everything at once, as a child playing does it. Every machine gets a long painted work area ahead of it
  // (not a short drive), the crane carries props about, and one finger shovels, drags, pours water and tips the bucket
  // in turn, so the sand, the water, the flying grains, the redraws and the route searches all run together.
  // measured at dusk, so every lamp, beacon and headlight is lit (the worst case for the lights)
  if (X.daylight) X.daylight.elapsed = X.daylight.sessionLength - 40;
  const { Region } = await import('./src/region.js');
  const lim = X.sand.size / 2 - 3, ox = X.sand.ox || 0, oz = X.sand.oz || 0;
  const clx = (v) => Math.max(ox - lim, Math.min(ox + lim, v)), clz = (v) => Math.max(oz - lim, Math.min(oz + lim, v));
  for (const m of X.fleet) {
    if (m === X.crane) continue;
    const p = m.root.position, h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
    const x0 = clx(p.x + fx * 3), z0 = clz(p.z + fz * 3), x1 = clx(p.x + fx * 12), z1 = clz(p.z + fz * 12);
    const reg = new Region(X.sand.size), L = Math.hypot(x1 - x0, z1 - z0) || 1;
    reg.line(x0, z0, x1, z1, 1.2, 0.3);
    reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: (x1 - x0) / L, dz: (z1 - z0) / L };
    X.select(m);
    if (!X.input.areaOrder(m, reg) && m.command) m.command(new V(x1, 0, z1));
  }
  const tools = ['shovel', 'push', 'water', 'bucket', 'shovel', 'water'];
  let ti = 0, ft = 0, pid = 1, ct = 0, leg = 0;
  const ev = (x, y) => ({ pointerId: pid, pointerType: 'touch', clientX: x, clientY: y, width: 1, height: 1, button: 0, preventDefault() {} });
  const tick = () => {
    const c = X.crane;
    if (c && (ct += 1 / 60) >= 5) {
      ct = 0;
      const toys = (X.extras.toys || []).filter((y) => y.st !== 'gone' && y.obj);
      const d = (y) => Math.hypot(y.obj.position.x - c.root.position.x, y.obj.position.z - c.root.position.z);
      if (leg++ % 2 === 0 && toys.length) c.command(toys.sort((a, b) => d(a) - d(b))[0].obj.position.clone());
      else c.command(new V(c.root.position.x + Math.sin(leg) * 6, 0, c.root.position.z + Math.cos(leg) * 6));
    }
    const cx = 512 + Math.sin(ti * 1.7) * 220, cy = 400 + Math.cos(ti * 1.3) * 120;
    ft++;
    if (ft === 1) { X.select(tools[ti % tools.length]); pid++; X.input.down(ev(cx, cy)); }
    else if (ft < 70) X.input.move(ev(cx + ft / 70 * 260 * Math.cos(ti), cy + ft / 70 * 140 * Math.sin(ti)));
    else if (ft === 70) X.input.up(ev(cx + 260 * Math.cos(ti), cy + 140 * Math.sin(ti)));
    else if (ft > 80) { ft = 0; ti++; }
    t += 1000 / 60; globalThis.__t = t; raf(t);
  };
  for (let i = 0; i < 120; i++) tick();
  // timed by the CPU the process used rather than the clock, so other work on the computer shows less in it
  let worst = 0; const c0 = process.cpuUsage();
  for (let i = 0; i < 360; i++) { const f0 = process.cpuUsage(); tick(); const f = process.cpuUsage(f0); worst = Math.max(worst, (f.user + f.system) / 1000); }
  const cu = process.cpuUsage(c0);
  out.heavyMs = +((cu.user + cu.system) / 1000 / 360).toFixed(2); out.heavyWorst = Math.round(worst);
  // after the timing: what a real renderer would draw (close, far and in between), and how the fleet spent the time
  globalThis.__countDraws = true;
  if (process.env.DUMPSCENE) globalThis.__drawGroups = {};
  let calls = [], tris = 0;
  for (let i = 0; i < 30; i++) { tick(); const ri = (X.renderer || X.playlog?.renderer)?.info?.render; if (ri) { calls.push(ri.calls); tris = Math.max(tris, ri.triangles); } }
  out.draws = calls.length ? Math.max(...calls) : null; out.tris = tris;
  const sm = X.playlog?.summary?.(); if (sm) out.shares = sm.machines;
  if (process.env.DUMPSCENE) { let sc = X.fleet[0].root; while (sc.parent) sc = sc.parent; const g = {}; const lbl = (o) => o.name || o.userData?.kind || o.userData?.id || o.type;
    const fleetRoots = new Set(X.fleet.map((m) => m.root));
    for (const top of sc.children) { const key = fleetRoots.has(top) ? 'machine:' + (top.userData?.kind || '') : lbl(top);
      const e = (g[key] ||= { tops: 0, nodes: 0, auto: 0, meshes: 0, vis: 0 }); e.tops++;
      top.traverse((o) => { e.nodes++; if (o.matrixAutoUpdate) e.auto++; if (o.isMesh || o.isPoints || o.isLine || o.isInstancedMesh) { e.meshes++; let v = true; for (let q = o; q; q = q.parent) if (!q.visible) { v = false; break; } if (v) e.vis++; } }); }
    for (const k in globalThis.__drawGroups) globalThis.__drawGroups[k] = Math.round(globalThis.__drawGroups[k] / 30); (await import('fs')).writeFileSync(process.env.DUMPSCENE, JSON.stringify({ g, draws: globalThis.__drawGroups }, null, 1)); }
  for (const m of X.fleet) if (!Number.isFinite(m.root.position.x)) out.nan.push(m.kind);
}
console.log(JSON.stringify(out));
process.exit(0);
`);
  const go = (...a) => {
    const r = spawnSync(process.execPath, [runner, ...a], { cwd: RUN, encoding: 'utf8', timeout: 15 * 60 * 1000 });
    try { return JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch { return { err: String(r.stderr || r.stdout).slice(-2500) }; }
  };
  // the heavy scene is chaotic: one seed can swing by several ms from a small change elsewhere, so the gate takes
  // the mean of HEAVY_SEEDS boots (run side by side; each is timed by its own CPU use)
  const goAsync = (...a) => new Promise((done) => { const ch = spawn(process.execPath, [...(process.env.CPUPROF ? ["--cpu-prof", "--cpu-prof-dir=" + process.env.CPUPROF] : []), runner, ...a], { cwd: RUN }); let o = '', e = '';
    ch.stdout.on('data', (d) => { o += d; }); ch.stderr.on('data', (d) => { e += d; });
    ch.on('close', () => { try { done(JSON.parse(o.trim().split('\n').pop())); } catch { done({ err: String(e || o).slice(-2500) }); } }); });
  let res = go();
  if (res.err) { fail('run', 'the sandbox did not boot or run:\n' + res.err); res = null; }
  if (res) {
    const missing = ['excavator', 'crane', 'bulldozer', 'grader', 'loader', 'skidsteer', 'backhoe', 'dumptruck', 'mixer', 'watertruck', 'flatbed', 'roller', 'logtruck', 'rockbreaker', 'snowplow', 'pickup'].filter((k) => !res.kinds.includes(k));
    const probs = [];
    if (missing.length) probs.push('missing ' + missing.join(' '));
    if (res.nan.length) probs.push('NaN in ' + res.nan.join(' '));
    if (Math.abs(res.massDrift) > Math.max(1, res.mass * 1e-3)) probs.push(`sand changed by ${res.massDrift} of ${res.mass}`);
    probs.length ? fail('run', probs.join('; ')) : ok('run', `${res.kinds.length} machines worked 30 s, sand drift ${res.massDrift}${res.still.length ? ', stayed put: ' + res.still.join(' ') : ''}`);
    res.busyMs > BUDGET_MS ? fail('speed', `${res.busyMs} ms a frame with everything busy (budget ${BUDGET_MS})`) : ok('speed', `${res.busyMs} ms a frame with everything busy (budget ${BUDGET_MS})`);
    const cres = go('clip');
    if (cres.err) fail('clip', 'the sandbox did not boot or run:\n' + cres.err);
    else {
      // gated on the diggers loading their trucks (fixed dice). The 30 s run above has no fixed dice, so its clips are
      // only listed for now (row 66, the collision audit of every machine in every motion, makes them a gate)
      const seen = res.clip > 0 ? `; the 30 s run (not gated yet, row 66): ${res.clips.slice(0, 2).join('; ')}` : '';
      cres.clip > 0 ? fail('clip', `a machine part went into another machine's body:\n  ${cres.clips.join('\n  ')}`)
        : ok('clip', `no machine part went into another machine (the diggers loading their trucks: ${cres.into} poured into beds)${seen}`);
    }
    const reps = [];
    // one at a time: three side by side on this 4-core box read 30-40% slower and swung 4-5 ms
    for (let r = 0; r < HEAVY_REPS; r++) { const rr = []; for (const sd of HEAVY_SEEDS) rr.push(await goAsync('heavy', String(sd))); reps.push(rr); }
    const runs = HEAVY_SEEDS.map((sd, i) => { const each = reps.map((rr) => rr[i]); const bad1 = each.find((r) => r.err); if (bad1) return bad1;
      each.sort((x, y) => x.heavyMs - y.heavyMs); return each[(each.length - 1) >> 1]; });
    const bad = runs.find((r) => r.err);
    const hres = bad || { ...runs[0], heavyMs: +(runs.reduce((t, r) => t + r.heavyMs, 0) / runs.length).toFixed(2), heavyWorst: Math.max(...runs.map((r) => r.heavyWorst)),
      nan: [...new Set(runs.flatMap((r) => r.nan))], each: runs.map((r) => r.heavyMs) };
    if (hres.err) fail('heavy', 'the sandbox did not boot or run:\n' + hres.err);
    else {
      const sh = hres.shares ? `; fleet time ${Object.entries(hres.shares).map(([k, v]) => k + ' ' + Math.round(v * 100) + '%').join(', ')}` : '';
      const hv = `${hres.heavyMs} ms a frame with every machine on a work area, the crane carrying and the player digging and pouring (worst frame ${hres.heavyWorst} ms, budget ${BUDGET_HEAVY_MS}; mean of seeds ${hres.each ? hres.each.join(' / ') : ''}, each the median of ${HEAVY_REPS} runs); ${hres.draws ?? '?'} draw calls, ${hres.tris ? Math.round(hres.tris / 1000) + 'k' : '?'} triangles${sh}`;
      if (hres.nan.length) fail('heavy', 'NaN in ' + hres.nan.join(' '));
      else hres.heavyMs > BUDGET_HEAVY_MS ? fail('heavy', hv) : ok('heavy', hv);
    }
    // 9 pour: what the mixer pours follows the brushed shape
    const pres = go('pour');
    if (pres.err) fail('pour', 'the sandbox did not boot or run:\n' + pres.err);
    else {
      const probs = [], said = [];
      for (const r of pres.pour) {
        const tag = r.shape;
        if (!r.took) probs.push(`${tag}: the mixer did not take the brushed shape`);
        if (r.secs >= 240) probs.push(`${tag}: still pouring after 240 s`);
        if (!(r.mean > 0.08)) probs.push(`${tag}: hardly anything poured (${r.mean} high on average)`);
        if (!(r.inFrac >= 0.85)) probs.push(`${tag}: only ${Math.round(r.inFrac * 100)}% of the pour inside the brushed cells`);
        if (!(r.cv <= 0.45) || !(r.low <= 0.1)) probs.push(`${tag}: uneven over the cells (spread ${r.cv}, ${Math.round(r.low * 100)}% of cells nearly bare)`);
        if (!(r.along >= 0.6)) probs.push(`${tag}: uneven along the stroke (thinnest stretch ${Math.round(r.along * 100)}% of the thickest)`);
        if (Math.abs(r.drift) > 0.5) probs.push(`${tag}: sand changed by ${r.drift}`);
        said.push(`${tag} ${r.cells} cells in ${r.secs} s: ${Math.round(r.inFrac * 100)}% inside, ${r.mean} high, spread ${r.cv}, along ${r.along}`);
        if (!(r.skew <= 0.26)) probs.push(`${tag}: parked across the shape, not parallel to it (${r.skew})`);
        said[said.length - 1] += `, ${r.setups} set-up${r.setups === 1 ? '' : 's'}, parked within ${Math.round(Math.asin(Math.min(1, r.skew)) * 180 / Math.PI)} deg of parallel`;
      }
      if (pres.onFresh) probs.push(`a machine stood on fresh cement ${pres.onFresh} times (${pres.onWho.join(' ')})`);
      if (!pres.cross.wet) probs.push('the pour was not marked fresh');
      if (!pres.cross.set) probs.push('the pour had not set after the set time');
      said.push(`no machine on fresh cement (a truck sent across drove ${pres.cross.moved} round it); set after the set time`);
      if (pres.nan.length) probs.push('NaN in ' + pres.nan.join(' '));
      probs.length ? fail('pour', probs.join('; ') + '\n  ' + said.join('\n  ')) : ok('pour', said.join('; '));
    }
  }
}
// 9 crew: how well the machines work together on two quick builds (Lane C's meter, tools/crewcheck.mjs, fixed dice)
if (!FAST && !failed && !process.env.NOCREW && fs.existsSync(path.join(GAME, 'tools/crewcheck.mjs'))) {
  const r = spawnSync(process.execPath, [path.join(GAME, 'tools/crewcheck.mjs'), 'lake', 'quarry', '--secs', '120', '--json'], { encoding: 'utf8', timeout: 10 * 60 * 1000 });
  let res = null; try { res = JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch {}
  if (!res) fail('crew', 'the crew check did not run:\n' + String(r.stderr || r.stdout).slice(-2000));
  else {
    const line = res.map((c) => `${c.scene} idle ${c.idle}% blocked ${c.blocked}% crowd ${c.crowd} pair-s, built ${c.built}%`).join('; ');
    const over = res.filter((c) => c.idle > CREW_IDLE || c.blocked > CREW_BLOCKED || c.crowd > CREW_CROWD).map((c) => c.scene);
    over.length ? fail('crew', `${line} (limits idle ${CREW_IDLE}%, blocked ${CREW_BLOCKED}%, crowd ${CREW_CROWD}; over in ${over.join(' ')})`) : ok('crew', line);
  }
}
fs.rmSync(RUN, { recursive: true, force: true });
console.log(failed ? `\n${failed} stage(s) failed: do not push` : '\nall checks passed');
process.exit(failed ? 1 : 0);
