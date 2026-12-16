// Perf work: list fields added to the sand and terrain after they were built, and fields whose kind of value changes
// while the heavy scene runs (both make V8 throw away fast code). node tools/world/harness.mjs tools/world/fields.mjs [seed]
import { boot } from './boot.mjs';
const seed = +(process.argv[2] || 777);
const { X, frame } = await boot('?newmachines=1', { fixedDice: seed });
const { Sand } = await import('./src/sim.js');
const kind = (v) => v === null ? 'null' : Array.isArray(v) ? 'array' : ArrayBuffer.isView(v) ? v.constructor.name : typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 2 ** 30 ? 'smi' : 'double') : typeof v;
const fresh = Object.keys(new Sand(X.sand.n, X.sand.size));
const watch = { sand: X.sand, terrain: X.terrain };
const seen = {};
for (const [name, o] of Object.entries(watch)) { seen[name] = new Map(); for (const k of Object.keys(o)) seen[name].set(k, new Set([kind(o[k])])); }
const extra = Object.keys(X.sand).filter((k) => !fresh.includes(k));
console.log('sand fields not made by the constructor:', extra.join(', ') || 'none');
const order = Object.keys(X.sand).slice(0, fresh.length).every((k, i) => k === fresh[i]);
console.log('sand constructor fields in same order:', order);
for (let f = 0; f < 400; f++) {
  frame();
  for (const [name, o] of Object.entries(watch)) {
    for (const k of Object.keys(o)) {
      const s = seen[name].get(k);
      if (!s) { seen[name].set(k, new Set([kind(o[k])])); console.log(`frame ${f}: ${name}.${k} added (${kind(o[k])})`); continue; }
      const kd = kind(o[k]); if (!s.has(kd)) { s.add(kd); console.log(`frame ${f}: ${name}.${k} now ${[...s].join('/')}`); }
    }
  }
}
process.exit(0);
