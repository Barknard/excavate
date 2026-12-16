// Row 55 (nature part): the seasons in lane N's files. Boots the game in one season and one place (the sandbox or the
// Nature Preserve), runs it a few seconds and checks what that season shows: the sandbox's grass ring and the bank of
// snow round the box (scenery.js), the plants' looks (flora.js), the day's light (daylight.js), what drifts down round
// the camera (weather.js), the birds (ambience.js). Summer must be exactly the old look.
// node tools/world/harness.mjs tools/nature/seasons.mjs <season> <sandbox|preserve>
import { boot } from './boot.mjs';
const sea = process.argv[2] || 'winter', where = process.argv[3] || 'sandbox';
const { X, run } = await boot(`?skip=1&seed=7&season=${sea}${where === 'preserve' ? '&preserve=1' : ''}`);
run(3);
const fails = [];
const need = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const { season } = await import('./src/season.js');
need(season.now === sea, `${where}: season ${season.now}`);
// what is in the scene
const all = [];
const root = X.daylight.scene;
root.traverse((o) => all.push(o));
const drift = all.find((o) => o.name === 'season-drift');
need(sea === 'summer' ? !drift : !!drift, `${where}: drift layer ${drift ? 'there' : 'none'}`);
if (drift) {
  need(drift.geometry.attributes.seed.count > 0, `${where}: drift has ${drift.geometry.attributes.seed.count} points`);
  need(drift.visible, `${where}: drift shown at the start zoom (span ${X.cam.span.toFixed(1)})`);
}
// the day's light
const sunHex = X.daylight.sun.color.getHexString(), bg = X.daylight.bg.getHexString();
console.log(`     light: sun #${sunHex} intensity ${X.daylight.sun.intensity.toFixed(2)}, sky #${bg}`);
if (sea === 'summer') need(sunHex === 'fff3df', `${where}: summer sun as before`);
if (sea === 'winter') need(X.daylight.sun.position.y < 25 * Math.sin(40 * Math.PI / 180), `${where}: winter sun lower`);
if (where === 'sandbox') {
  // instanced meshes in the scenery: tufts, flowers, leaves, snow bank
  const counts = all.filter((o) => o.isInstancedMesh && !o.name).map((o) => o.count);
  console.log(`     sandbox instanced counts: ${counts.join(', ')}`);
  if (sea === 'winter') need(counts.some((n) => n > 60 && n <= 150) && !counts.some((n) => n > 300), `${where}: winter: snow bank, few tufts, no flowers`);
  if (sea === 'summer') need(counts.some((n) => n >= 300), `${where}: summer: full tufts`);
  if (sea === 'autumn') need(counts.some((n) => n >= 380 && n <= 420), `${where}: autumn: fallen leaves`);
}
if (where === 'preserve') {
  const fl = X.preserve.flora, k = fl.kinds;
  const n = (name) => k[name].items.n;
  console.log(`     flora: ${Object.keys(k).map((nm) => nm + ' ' + n(nm)).join(', ')}`);
  if (sea === 'winter') need(n('snowpine') > n('pine'), `${where}: winter: pines on the snow carry snow (${n('snowpine')} snowy, ${n('pine')} plain)`);
  if (sea === 'spring') need(n('flowers') > 0, `${where}: spring flowers`);
}
console.log(fails.length ? `${fails.length} failed` : 'all passed');
process.exit(fails.length ? 1 : 0);
