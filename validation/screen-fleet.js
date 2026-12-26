// Screens every space station and bright satellite against the whole loaded catalog for the next N hours
// and writes data/conjunctions.json, which the app shows as "Closest approaches in the catalog".
const OC = require('../orbit-core.js'), fs = require('fs'), path = require('path');
const hours = +(process.argv[2] || 12), dataDir = path.join(__dirname, '..', 'data');
let objs = [];
for (const g of ['stations', 'visual', 'starlink', 'fengyun-1c-debris', 'cosmos-2251-debris', 'iridium-33-debris'])
  objs.push(...OC.parseTLE(fs.readFileSync(path.join(dataDir, g + '.tle'), 'utf8'), g));
const t0 = new Date(process.argv[3] || Date.now());
const prim = objs.filter(o => o.group === 'stations' || (process.argv[4] === '--bright' && o.group === 'visual'));
const seen = new Set(), ev = [];
for (const p of prim) {
  const r = OC.screen(p, objs, t0, hours, { reportKm: 10 });
  for (const e of r.events) { const k = [p.norad, e.other.norad].sort().join('-') + Math.round(e.tca / 6e4);
    if (seen.has(k)) continue; seen.add(k);
    ev.push({ a: p.name, an: p.norad, b: e.other.name, bn: e.other.norad, bgroup: e.other.group, tca: e.tca.toISOString(), missKm: +e.missKm.toFixed(3), vrelKmS: +e.vrelKmS.toFixed(2) }); }
}
ev.sort((x, y) => x.missKm - y.missKm);
const out = { generated: new Date().toISOString(), start: t0.toISOString(), hours, primaries: prim.length, catalog: objs.length, thresholdKm: 10, events: ev };
fs.writeFileSync(path.join(dataDir, 'conjunctions.json'), JSON.stringify(out, null, 1));
console.log(prim.length, 'primaries,', ev.length, 'passes under 10 km; closest:', ev.slice(0, 5).map(e => `${e.a} / ${e.b} ${e.missKm} km`).join('; '));
