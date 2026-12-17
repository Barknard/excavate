// Excavate's load pictures (row 78): the same scenes as tools/loadcheck.mjs, in a real browser, with a picture of
// every bucketful (the last moment it is carried before it pours), every truck load (the last moment the truck is
// level and loaded before it tips) and every dumped pile (6 s after the tip). Each kind is laid side by side in one
// picture per scene, so a glance shows whether every scoop and load looks different.
//   node tools/loadshots.mjs <out dir> [--only mpm|off] [--secs N] [--scenes 0,3]     (SEEDS=1 as loadcheck)
// Needs puppeteer-core and @sparticuz/chromium (PW=/tmp/pw, the folder holding their node_modules) and python3 to
// serve the game. Slow: a software-drawn browser, about 2 to 4 minutes a scene.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ME = fileURLToPath(import.meta.url);
const GAME = process.env.GAME ? path.resolve(process.env.GAME) : path.resolve(path.dirname(ME), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(argv[0] && !argv[0].startsWith('--') ? argv[0] : 'loadshots');
const SECS = +opt('--secs', 260);
const PW = process.env.PW || '/tmp/pw';
const req = createRequire(path.join(PW, 'node_modules/'));
const chromium0 = req('@sparticuz/chromium'), chromium = chromium0.default || chromium0, puppeteer = req('puppeteer-core');
// the scenes of tools/loadcheck.mjs, in the same order
const BASE = [
  { kind: 'excavator', g: 0, wet: 0.05, name: 'excavator dry sand' },
  { kind: 'excavator', g: 0, wet: 0.6, name: 'excavator wet sand' },
  { kind: 'excavator', g: 3, wet: 0.35, name: 'excavator clay' },
  { kind: 'excavator', g: 2, wet: 0.1, name: 'excavator gravel' },
  { kind: 'loader', g: 1, wet: 0.2, name: 'wheel loader soil' },
  { kind: 'loader', g: 0, wet: 0.6, name: 'wheel loader wet sand' },
  { kind: 'skidsteer', g: 0, wet: 0.1, name: 'skid steer sand' },
  { kind: 'backhoe', g: 1, wet: 0.2, name: 'backhoe soil' },
];
const MODES = opt('--only', '') ? [opt('--only')] : ['off', 'mpm'];
const SEEDS = (process.env.SEEDS || '1').split(',').map(Number);
let SCENES = [];
for (const seed of SEEDS) for (const mode of MODES) BASE.forEach((b, si) => SCENES.push({ ...b, mode, seed, si }));
if (opt('--scenes')) { const keep = opt('--scenes').split(',').map(Number); SCENES = SCENES.filter((s, i) => keep.includes(i)); }
fs.mkdirSync(OUT, { recursive: true });

const PORT = 8840 + Math.floor(Math.random() * 100);
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: GAME, stdio: 'ignore' });
const stop = () => { try { srv.kill(); } catch {} };
process.on('exit', stop);
await new Promise((r) => setTimeout(r, 800));

const W = 600, H = 450;
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], headless: true, protocolTimeout: 1800000 });
const summary = [];
try {
  for (const S of SCENES) {
    const t0 = Date.now();
    const p = await browser.newPage(); await p.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => console.error('page error', S.name, S.mode, e.message.slice(0, 300)));
    // the game's clock and frames are driven from here (as loadcheck's stand-in does), and its dice are seeded the same
    await p.evaluateOnNewDocument((seed0) => {
      let seed = seed0; Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
      window.__t = 0; const now = () => window.__t; Object.defineProperty(performance, 'now', { value: now, configurable: true });
      window.__raf = null; window.requestAnimationFrame = (f) => { window.__raf = f; return 1; };
      try { localStorage.clear(); } catch {}
    }, S.seed * 7919 + 13 + S.si * 104729);   // each scene its own dice (else dry and wet sand bucketfuls come out alike)
    await p.goto(`http://127.0.0.1:${PORT}/index.html?newmachines=1&skip=1&season=summer${S.mode === 'mpm' ? '&grains=mpm' : ''}`, { waitUntil: 'load' });
    await p.waitForFunction(() => window.excavate && window.__raf, { timeout: 120000 });
    const setup = await p.evaluate(async (S) => {
      for (const id of ['intro', 'title', 'menu']) document.getElementById(id)?.remove();
      const X = window.excavate, SD = X.sand;
      let t = 0; window.__step = () => { t += 1000 / 60; window.__t = t; window.__raf(t); };
      if (X.weather && X.weather.set) X.weather.set('sunny', true);
      for (let i = 0; i < 120; i++) window.__step();
      const { Region } = await import('./src/region.js');
      const m = X.fleet.find((q) => q.kind === S.kind), T = X.fleet.find((q) => q.kind === 'dumptruck');
      if (!m || !T) return 'no ' + (m ? 'dump truck' : S.kind);
      X.fleet.forEach((o, i) => { if (o !== m && o !== T) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; } });
      let k = 0;
      for (const toy of X.extras.toys) {
        if (toy.st !== 'out' || Math.abs(toy.x) > 18 || Math.abs(toy.z) > 18) continue;
        toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = SD.heightAt(toy.x, toy.z); k++;
        X.extras.placeToy(toy);
      }
      m.root.position.set(0, 0, -6); m.heading = 0; m.placeOnGround(1);
      const p = m.root.position, gx = p.x, gz = p.z + 5;
      for (let j = 0; j < SD.n; j++) for (let i = 0; i < SD.n; i++) {
        const [x, z] = SD.toWorld(i, j); if (Math.hypot(x - gx, z - gz) > 7) continue;
        const c = SD.idx(i, j); SD.mat[c] = S.g; if (SD.m) SD.m[c] = S.wet; if (SD.w) SD.w[c] = 0;
      }
      if (SD.wakeCells) SD.wakeCells(0, 0, SD.n - 1, SD.n - 1);
      if (SD.markDirtyCells) SD.markDirtyCells(0, 0, SD.n - 1, SD.n - 1);
      const reg = new Region(SD.size);
      if (S.kind === 'loader' || S.kind === 'skidsteer') {
        const x0 = p.x, z0 = p.z + 4, x1 = p.x, z1 = p.z + 8;
        reg.line(x0, z0, x1, z1, 1.5, 0.3);
        reg.stroke = { x: x0, z: z0, base: SD.heightAt(x0, z0), dx: 0, dz: 1 };
        T.root.position.set(p.x - 5, T.root.position.y, p.z - 2); T.heading = 0;
      } else {
        if (S.kind === 'backhoe') { reg.line(p.x, p.z + 4, p.x, p.z + 9, 1.0, 0.3); reg.stroke = { x: p.x, z: p.z + 4, base: SD.heightAt(p.x, p.z + 4), dx: 0, dz: 1 }; }
        else reg.line(p.x - 1.5, p.z + 4.5, p.x + 1.5, p.z + 4.5, 1.6, 0.3);
        T.root.position.set(p.x - 6, T.root.position.y, p.z + 1); T.heading = 0;
      }
      X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
      X.select(m); X.input.areaOrder(m, reg); X.select(null);
      // close in: the narrowest zoom, the camera parked wherever a picture is taken
      X.cam.view = 'close'; X.cam.span = 6; X.cam.follow = null; window.dispatchEvent(new Event('resize'));
      const world = X.excavator.root.parent, canvas = document.querySelector('canvas');
      const holderOf = (o) => { const lm = (o.part && (o.part('loadMesh') || o.part('hload'))) || null; return (lm && lm.parent) || o.bed || o.bucket || o.hbucket; };
      const mH = holderOf(m), tH = holderOf(T);
      const wp = (o) => { o.updateMatrixWorld(true); const box = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; const v = X.excavator.root.position.clone();
        o.traverse((q) => { if (!q.isMesh || !q.geometry) return; if (!q.geometry.boundingBox) q.geometry.computeBoundingBox(); const bb = q.geometry.boundingBox; for (let c = 0; c < 8; c++) { v.set(c & 1 ? bb.max.x : bb.min.x, c & 2 ? bb.max.y : bb.min.y, c & 4 ? bb.max.z : bb.min.z).applyMatrix4(q.matrixWorld); ['x', 'y', 'z'].forEach((a, k) => { box.min[k] = Math.min(box.min[k], v[a]); box.max[k] = Math.max(box.max[k], v[a]); }); } });
        return { x: (box.min[0] + box.max[0]) / 2, y: (box.min[1] + box.max[1]) / 2, z: (box.min[2] + box.max[2]) / 2, ext: Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2], 0.5) }; };   // the middle of what the holder draws
      // a picture centred on a point: the world drawn for one frame, the canvas middle cut out (w x h pixels)
      const fit = (span) => { if (Math.abs(X.cam.span - span) > 0.05) { X.cam.span = span; window.dispatchEvent(new Event('resize')); } };
      const pic = (at, w, h, span) => {
        fit(span);
        X.cam.follow = null; X.cam.vel.set(0, 0, 0); X.cam.target.set(at.x, at.y, at.z); X.input.hooks && X.input.hooks.panBy ? X.input.hooks.panBy(0, 0) : X.cam.vel.set(1e-4, 0, 0);
        // no haze in a picture: the close zoom puts the haze's start near the camera's distance
        world.visible = true; const fog = world.fog, fn = fog && fog.near, ff = fog && fog.far;
        if (fog) { const keep = world.onBeforeRender; world.onBeforeRender = function (...a) { fog.near = 1e4; fog.far = 2e4; if (keep) keep.apply(this, a); }; window.__step(); world.onBeforeRender = keep; fog.near = fn; fog.far = ff; }
        else window.__step();
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, w, h);
        if (!st.full) st.full = canvas.toDataURL('image/png');
        world.visible = false;
        return c.toDataURL('image/png');
      };
      world.visible = false;   // nothing drawn while the clock runs (the pictures draw it)
      const cap = m.capacity || 46, st = window.__st = { full: null, scoops: [], loads: [], piles: [], held: 0, best: null, since: 99, pouring: false, tBest: null, tSince: 99, wasTip: false, pile: null, f: 0 };
      window.__st = st;
      window.__run = (frames) => {
        for (let i = 0; i < frames; i++) {
          window.__step(); st.f++;
          const L = m.load || 0;
          st.since++; st.tSince++;
          // as loadcheck: the last moment it is carried before it pours (a load that spills on the way up as carried)
          if (st.pouring) { if (L < 0.12 * cap) { st.pouring = false; st.held = 0; } }
          if (!st.pouring && L > 0.12 * cap && st.since >= 20) { st.since = 0; st.held = L; const a = wp(mH); st.best = { img: pic(a, 240, 180, Math.max(2.5, 4 * a.ext)), fill: L / cap }; }
          if (!st.pouring && st.held > 0.12 * cap && L < 0.5 * st.held) {
            if (st.best) st.scoops.push({ img: st.best.img, fill: st.held / cap, t: t / 1000 });
            st.held = 0; st.best = null; st.pouring = true;
          }
          const tl = T.load || 0, tip = (T.tilt || 0) > 0.05;
          if (!tip && tl > 0.2 * T.capacity && st.tSince >= 60) { st.tSince = 0; const a = wp(tH); st.tBest = { img: pic(a, 400, 300, 2.1 * a.ext), fill: tl / T.capacity }; }
          if (tip && !st.wasTip && tl > 0.05 * T.capacity) {
            if (st.tBest) st.loads.push({ img: st.tBest.img, fill: tl / T.capacity, t: t / 1000 });
            st.tBest = null;
            const hd = T.heading, q = T.root.position;
            const px = q.x - Math.sin(hd) * 3.2, pz = q.z - Math.cos(hd) * 3.2, g = [];
            for (let j = 0; j < 25; j++) for (let i = 0; i < 25; i++) g.push(SD.heightAt(px + (i - 12) * 0.4, pz + (j - 12) * 0.4));
            st.pile = { x: px, z: pz, g, tip: 0, after: 0, fill: tl / T.capacity };
          }
          if (st.pile) {
            st.pile.tip += 1 / 60;
            if (!tip && st.pile.tip > 4 && (st.pile.after += 1 / 60) > 6) {
              // centred on where the ground rose most (the pile lands by the drop flag, not always behind the truck)
              const P = st.pile; let best = -1, bx = P.x, bz = P.z;
              for (let j = 0; j < 25; j++) for (let i = 0; i < 25; i++) { const x = P.x + (i - 12) * 0.4, z = P.z + (j - 12) * 0.4, d = SD.heightAt(x, z) - P.g[j * 25 + i]; if (d > best) { best = d; bx = x; bz = z; } }
              st.piles.push({ img: pic({ x: bx, y: SD.heightAt(bx, bz), z: bz }, 600, 450, 9), fill: P.fill, t: t / 1000 }); st.pile = null;
            }
          }
          st.wasTip = tip;
        }
        return { scoops: st.scoops.length, loads: st.loads.length, piles: st.piles.length };
      };
      return 'ok';
    }, S);
    if (setup !== 'ok') { console.error(S.name, S.mode, setup); await p.close(); continue; }
    let got = null;
    for (let f = 0; f < SECS * 60; f += 600) got = await p.evaluate((n) => window.__run(n), Math.min(600, SECS * 60 - f));
    // side by side: one row per kind, up to 6 a row, each labelled with its fill
    const slug = `${S.kind}-${['sand', 'soil', 'gravel', 'clay'][S.g] || 'g' + S.g}-wet${Math.round(S.wet * 100)}-${S.mode}-s${S.seed}`;
    const png = await p.evaluate(async (title) => {
      const st = window.__st, rows = [['bucketfuls', st.scoops, 240, 180], ['truck loads', st.loads, 400, 300], ['dumped piles', st.piles, 600, 450]];
      const scale = { 240: 1.25, 400: 0.75, 600: 0.5 }, cw = 300, per = 5, pad = 6;
      const lines = rows.map(([name, list]) => Math.max(1, Math.ceil(Math.min(list.length, 15) / per)));
      const rh = 225 + 22, Wd = per * (cw + pad) + pad, Hd = 34 + rows.reduce((a, r, i) => a + 24 + lines[i] * rh, 0);
      const c = document.createElement('canvas'); c.width = Wd; c.height = Hd; const g = c.getContext('2d');
      g.fillStyle = '#20242a'; g.fillRect(0, 0, Wd, Hd); g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText(title, pad, 24);
      let y = 34;
      const load = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = src; });
      for (let r = 0; r < rows.length; r++) {
        const [name, list, w, h] = rows[r];
        g.fillStyle = '#ffd34d'; g.font = 'bold 15px sans-serif'; g.fillText(`${name} (${list.length})`, pad, y + 17); y += 24;
        const sc = scale[w];
        for (let k = 0; k < Math.min(list.length, 15); k++) {
          const im = await load(list[k].img), cx = pad + (k % per) * (cw + pad), cy = y + Math.floor(k / per) * rh;
          g.drawImage(im, cx, cy, w * sc, h * sc);
          g.fillStyle = '#ddd'; g.font = '13px sans-serif'; g.fillText(`${Math.round(list[k].fill * 100)}% full, ${Math.round(list[k].t)} s`, cx, cy + h * sc + 15);
        }
        y += lines[r] * rh;
      }
      return c.toDataURL('image/png');
    }, `${S.name}, ${S.mode === 'mpm' ? 'particle sand' : 'grains off'}, seed ${S.seed}`);
    if (process.env.FULL) fs.writeFileSync(path.join(OUT, slug + '-full.png'), Buffer.from((await p.evaluate(() => window.__st.full)).split(',')[1], 'base64'));
    fs.writeFileSync(path.join(OUT, slug + '.png'), Buffer.from(png.split(',')[1], 'base64'));
    summary.push({ scene: slug, ...got });
    console.log(slug, JSON.stringify(got), Math.round((Date.now() - t0) / 1000) + ' s');
    await p.close();
  }
} finally { await browser.close(); stop(); }
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 1));
