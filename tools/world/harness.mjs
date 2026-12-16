// Headless harness for the world lane's tests (tools/world): copies the game's src into a temp dir with a stand-in three (as
// tools/check.mjs does), then runs a child script there. Usage: node tools/world/harness.mjs <child.mjs> [args...]
import fs from 'fs'; import path from 'path'; import os from 'os';
import { spawnSync } from 'child_process'; import { pathToFileURL } from 'url';
const GAME = process.env.GAME || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'water-test-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.pr = 1; globalThis.__renders = 0; } setPixelRatio(p) { this.pr = p; } getPixelRatio() { return this.pr; } setSize() {} render(scene) { globalThis.__renders++; if (scene.matrixWorldAutoUpdate !== false || process.env.FORCE_UMW) scene.updateMatrixWorld(); } }   // (as three does: main.js updates the matrices itself in drawScene)\n`);
fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
fs.copyFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'boot.mjs'), path.join(RUN, 'boot.mjs'));
const child = path.resolve(process.argv[2]);
fs.copyFileSync(child, path.join(RUN, 'child.mjs'));
const r = spawnSync(process.execPath, [...(process.env.PROF ? ["--cpu-prof", "--cpu-prof-dir=" + process.env.PROF] : []), path.join(RUN, 'child.mjs'), ...process.argv.slice(3)], { cwd: RUN, stdio: 'inherit', timeout: 30 * 60 * 1000 });
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(r.status ?? 1);
