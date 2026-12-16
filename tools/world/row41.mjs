// Row 41 (Lane W part): a painted area's cells carry a level (how deep they dig or how high they build, 1..5) that
// survives the area's merges, moves, cuts and splits, so the crew lane can paint "again" over an order.
// node tools/world/harness.mjs tools/world/row41.mjs
import { Region, DEEP_STEP } from './src/region.js';
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const a = new Region(64);
a.stamp(0, 0, 2);
need(a.lvl === null && a.level(a.list[0]) === 1 && a.topLevel() === 1, 'a fresh area is all level 1, with no level array');
need(a.setLevel(a.list[0], 1) === false && a.lvl === null, 'setting level 1 on a fresh area makes no array');
need(a.deepOf(null, { deep: 0.6 }) === 0.6 && a.deepOf(null, null) === 0, 'an area with no levels digs as deep as its stroke says');
const c0 = a.list[0], c1 = a.list[1];
a.setLevel(c0, 3);
need(a.level(c0) === 3 && a.level(c1) === 1 && a.topLevel() === 3, 'a cell set to 3 reads 3, the rest 1, top 3');
need(Math.abs(a.deepOf([c0]) - 2 * DEEP_STEP) < 1e-9 && a.deepOf([c1]) === 0, 'deepOf: two steps deeper for a level-3 cell, none for level 1');
// merge: the higher level wins, and a merge that only raises a level still counts as a change
const b = new Region(64);
b.stamp(0, 0, 2);
b.setLevel(c1, 4); b.setLevel(c0, 2);
const v = a.version, added = a.merge(b);
need(added === 0 && a.version > v, 'painting the same cells again with higher levels changes the area (version up) without adding cells');
need(a.level(c0) === 3 && a.level(c1) === 4, 'merge keeps the higher level of each cell');
// minus, inFrameOf, splitBad keep levels
const cut = new Region(64); cut.stamp(3, 3, 0.4);
const m = a.minus(cut);
need(m.level(c0) === 3 && m.level(c1) === 4, 'minus keeps the levels of the cells it keeps');
const moved = a.inFrameOf(new Region(64, 8, 0));
const k1 = moved.mapCell(a, c1);
need(k1 >= 0 && moved.level(k1) === 4, 'the area laid over a moved window keeps its levels');
a.judge = () => true; a.bad = new Uint8Array(a.n * a.n); a.bad[a.list[a.list.length - 1]] = 1; a.nBad = 1;
const out = a.splitBad();
need(out && a.level(c0) === 3 && a.level(c1) === 4 && a.topLevel() === 4, 'splitting the no-cells off keeps the levels of the rest');
console.log(fails.length ? `row41 NOT OK (${fails.length})` : 'row41 OK');
process.exit(fails.length ? 1 : 0);
