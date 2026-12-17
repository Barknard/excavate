// browser check (row 93): X button, Escape and right click on empty ground put a machine down. node tools/deselcheck.mjs [gameDir] (needs /tmp/pw puppeteer-core + @sparticuz/chromium). Each case waits (up to 4 s) for the page to settle, then checks.
import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const GAME = process.argv[2] || new URL('..', import.meta.url).pathname, PORT = 8000 + Math.floor(Math.random() * 900);
const req = createRequire('/tmp/pw/node_modules/');
const chromium0 = req('@sparticuz/chromium'), chromium = chromium0.default || chromium0, puppeteer = req('puppeteer-core');
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: GAME, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], headless: true });
const p = await browser.newPage(); await p.setViewport({ width: 1024, height: 768 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://127.0.0.1:${PORT}/?skip=1`, { waitUntil: 'load' });
await p.waitForFunction(() => window.excavate && window.excavate.fleet && window.excavate.fleet.length > 3, { timeout: 120000 });
await p.evaluate(() => { const t = document.getElementById('title'); if (t) t.remove(); }); await new Promise((r) => setTimeout(r, 3000));
const state = () => p.evaluate(() => { const X = window.excavate, b = document.querySelector('.desel-x'), s = document.querySelector('.stop-sign'); return { sel: X.input.sel === null ? null : typeof X.input.sel === 'string' ? X.input.sel : X.input.sel.kind, x: b ? !b.hidden : 'none', stop: s ? !s.hidden : 'none', follow: X.cam.follow ? X.cam.follow.kind : null, sel2: X.fleet.filter((m) => m.selected).length }; });
const pick = async () => { await p.evaluate(() => { const X = window.excavate, m = X.fleet.find((q) => q.kind === 'excavator'); X.select(m); m.tapOnMachine && !m.isAwake() && m.tapOnMachine(); }); await new Promise((r) => setTimeout(r, 1200)); };
let fail = 0; const check = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
// the X shows straight away, also while the machine is still waking up
const early = await p.evaluate(async () => { const X = window.excavate, m = X.fleet.find((q) => q.kind === 'bulldozer') || X.fleet[1]; X.select(m); m.tapOnMachine && !m.isAwake() && m.tapOnMachine(); await new Promise((r) => setTimeout(r, 300)); const b = document.querySelector('.desel-x'); return { kind: m.kind, state: m.state, awake: m.isAwake(), x: !b.hidden }; });
check(early.x, `X shows 0.3 s after picking, while ${early.state} (${JSON.stringify(early)})`);
await pick(); let s = await state(); check(s.sel === 'excavator' && s.x === true, `picked: X shows (${JSON.stringify(s)})`);
// give it an order first, so we see it carries on
await p.evaluate(() => { const X = window.excavate, m = X.fleet.find((q) => q.kind === 'excavator'); window.__ord = m.command ? m.command(m.root.position.clone().set(m.root.position.x + 4, 0, m.root.position.z + 3)) : null; });
const xb = await p.evaluate(() => { const b = document.querySelector('.desel-x').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
await p.mouse.click(xb.x, xb.y); await new Promise((r) => setTimeout(r, 1500));
s = await state(); const busy = await p.evaluate(() => { const m = window.excavate.fleet.find((q) => q.kind === 'excavator'); return { state: m.state, orders: (m.orders || []).length, target: !!m.target }; });
check(s.sel === null && s.x === false && s.stop === false && s.sel2 === 0 && s.follow === null, `X press: nothing picked (${JSON.stringify(s)})`);
console.log('     machine after X', JSON.stringify(busy), 'command gave', await p.evaluate(() => window.__ord));
// a tap on empty sand now does nothing
await p.mouse.click(512, 600); await new Promise((r) => setTimeout(r, 1500)); s = await state(); check(s.sel === null, `tap on sand with nothing picked: still nothing (${s.sel})`);
// Escape
await pick(); await p.keyboard.press('Escape'); await p.waitForFunction(() => window.excavate.input.sel === null && document.querySelector('.desel-x').hidden, { timeout: 4000 }).catch(() => {}); s = await state(); check(s.sel === null && s.x === false, `Escape puts it down (${JSON.stringify(s)})`);
// right click on empty ground (find a spot with no machine)
await pick();
const spot = await p.evaluate(() => { const X = window.excavate, I = window.excavate.input; for (const [x, y] of [[300, 450], [700, 450], [512, 300], [300, 250], [720, 250], [512, 500], [200, 400], [820, 400]]) if (!I.machineAt(x, y) && I.worldAt(x, y) && document.elementFromPoint(x, y) === document.querySelector('canvas')) return [x, y]; return null; });
await p.mouse.click(spot[0], spot[1], { button: 'right' }); await new Promise((r) => setTimeout(r, 1500)); s = await state(); check(s.sel === null, `right click on empty ground puts it down (${JSON.stringify(s)})`);
// right click on another machine still teams up (not deselect)
await pick();
const other = await p.evaluate(() => { const X = window.excavate, I = X.input, t = X.fleet.find((q) => q.kind === 'dumptruck'); const v = I.screenOf(t.root.position); return v; });
await p.mouse.click(other[0], other[1], { button: 'right' }); await new Promise((r) => setTimeout(r, 1500)); s = await state(); check(s.sel === 'excavator', `right click on another machine keeps the pick (${s.sel})`);
// a plain tap on empty ground with a machine picked is still a move (stays picked)
const sp2 = await p.evaluate(() => { const X = window.excavate, I = window.excavate.input; for (const [x, y] of [[300, 450], [700, 450], [512, 300], [300, 250], [720, 250], [512, 500], [200, 400], [820, 400]]) if (!I.machineAt(x, y) && I.worldAt(x, y) && document.elementFromPoint(x, y) === document.querySelector('canvas')) return [x, y]; return null; });
await p.mouse.click(sp2[0], sp2[1]); await new Promise((r) => setTimeout(r, 1500)); s = await state(); check(s.sel === 'excavator', `left tap on ground with a machine picked keeps the pick (a move) (${s.sel})`);
check(!errs.length, `no page errors ${errs.slice(0, 2).join(' | ')}`);
// shots skipped (slow in swiftshader)

console.log(fail ? `${fail} failed` : 'all passed');
await browser.close(); srv.kill(); process.exit(fail ? 1 : 0);
