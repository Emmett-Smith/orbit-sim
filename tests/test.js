// node --test tests/test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const OC = require('../orbit-core.js');
const D = path.join(__dirname, '../data/');
const cat = ['stations', 'visual', 'starlink', 'fengyun-1c-debris', 'cosmos-2251-debris', 'iridium-33-debris'].flatMap(g => OC.parseTLE(fs.readFileSync(D + g + '.tle', 'utf8'), g));
const iss = cat.find(o => o.norad === 25544), t0 = new Date('2026-12-25T23:45:00Z');

test('screening finds the same passes as checking every second', () => {
  const H = 6, R = 100, got = OC.screen(iss, cat, t0, H, { reportKm: R, padKm: 110 });
  // Brute force: every object whose altitude band comes near, one-second steps.
  const near = cat.filter(c => c !== iss && c.apogeeKm > iss.perigeeKm - 150 && c.perigeeKm < iss.apogeeKm + 150);
  const P = []; for (let s = 0; s <= H * 3600; s++) P.push(OC.position(iss, new Date(+t0 + s * 1000)));
  let brute = [];
  for (const c of near) {
    let d = [Infinity, Infinity], skip = 0;
    for (let s = 0; s <= H * 3600; s++) {
      if (s < skip) continue;
      const q = OC.position(c, new Date(+t0 + s * 1000)); if (!q) break;
      const x = OC.norm(OC.sub(P[s], q));
      if (x > 1000) { skip = s + Math.floor((x - 600) / 16); d = [Infinity, Infinity]; continue; } // cannot close faster than 16 km/s
      if (d[1] < d[0] && d[1] <= x && d[1] < R - 8) brute.push([c.norad, s - 1, d[1]]);
      d = [d[1], x];
    }
  }
  const docked = new Set(brute.filter(b => b[2] < 5 && cat.find(o => o.norad === b[0]).group === 'stations').map(b => b[0]));
  brute = brute.filter(b => !docked.has(b[0]));
  assert.ok(brute.length > 5, 'needs real passes to compare');
  for (const [id, s, miss] of brute) {
    const m = got.events.find(e => e.other.norad === id && Math.abs((e.tca - t0) / 1000 - s) < 2);
    assert.ok(m, `missed ${id} at ${s}s ${miss} km`); assert.ok(m.missKm <= miss + 0.01);
  }
  console.log(`brute force passes: ${brute.length}, all found`);
});

test('1 m/s forward moves the ISS as linear orbit theory predicts after a day', () => {
  const m = OC.planManeuver(iss, t0, 0, 1, 0, 24), n = 2 * Math.PI / (iss.periodMin * 60), T = 86400;
  const along = Math.abs(4 * Math.sin(n * T) / n - 3 * T) / 1000, radial = 2 * (1 - Math.cos(n * T)) / n / 1000;
  const got = OC.norm(m.offsetAt(new Date(+t0 + T * 1000)));
  assert.ok(Math.abs(got - Math.hypot(along, radial)) / got < 0.02, `${got} vs ${Math.hypot(along, radial)}`);
});

test('the avoidance burn clears every pass, and smaller ones do not', () => {
  const H = 12, target = 15, r = OC.planAvoidance(iss, cat, t0, H, { targetKm: target });
  assert.ok(r.found);
  const again = OC.screen(iss, cat, t0, H, { reportKm: 100, padKm: 60, man: r.man });
  assert.ok(!again.events.length || again.events[0].missKm >= target);
  for (let k = 0; k * 0.1 < Math.abs(r.dv) - 1e-9; k++) for (const s of [1, -1]) {
    const e = OC.screen(iss, cat, t0, H, { reportKm: target, padKm: 60, man: OC.planManeuver(iss, t0, 0, s * k * 0.1, 0, H) }).events;
    assert.ok(e.length > 0, `${s * k * 0.1} m/s would also have worked`);
  }
  console.log(`ISS, 12 h, 15 km: ${r.dv} m/s, closest ${r.before.events[0].missKm.toFixed(1)} -> ${again.events[0]?.missKm.toFixed(1)} km, rounds ${r.rounds}`);
});
