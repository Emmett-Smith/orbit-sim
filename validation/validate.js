// Checks satellite.js SGP4 (the propagator the simulator uses) against Vallado's
// published SGP4 verification cases (SGP4-VER.TLE -> tcppver.out, "Revisiting
// Spacetrack Report #3", AIAA 2006-6753). Run: node validation/validate.js
const fs = require('fs');
const path = require('path');
const sat = require('../vendor/satellite.min.js');
const here = __dirname;
const out = fs.readFileSync(path.join(here, 'tcppver.out'), 'utf8').split('\n');
const tle = fs.readFileSync(path.join(here, 'SGP4-VER.TLE'), 'utf8').split('\n').filter(l => !l.startsWith('#'));
const l1s = {};
for (let i = 0; i < tle.length; i++) {
  if (tle[i].startsWith('1 ') && tle[i + 1] && tle[i + 1].startsWith('2 ')) {
    l1s[parseInt(tle[i].slice(2, 7))] = [tle[i], tle[i + 1].slice(0, 69)];
  }
}
let cur = null, rows = [], worstR = 0, worstV = 0, n = 0, errs = [];
const perSat = {};
for (const line of out) {
  const t = line.trim().split(/\s+/);
  if (t.length === 2 && t[1] === 'xx') { cur = parseInt(t[0]); continue; }
  if (cur == null || t.length < 7 || !l1s[cur]) continue;
  const tsince = parseFloat(t[0]);
  const ref = t.slice(1, 7).map(Number);
  const rec = sat.twoline2satrec(l1s[cur][0], l1s[cur][1]);
  const pv = sat.sgp4(rec, tsince);
  if (!pv || !pv.position) { errs.push(cur + "@" + tsince); continue; }
  const dr = Math.hypot(pv.position.x - ref[0], pv.position.y - ref[1], pv.position.z - ref[2]);
  const dv = Math.hypot(pv.velocity.x - ref[3], pv.velocity.y - ref[4], pv.velocity.z - ref[5]);
  n++;
  perSat[cur] = Math.max(perSat[cur] || 0, dr);
  if (dr > worstR) worstR = dr;
  if (dv > worstV) worstV = dv;
}
const sats = Object.keys(perSat).length;
const within1m = Object.values(perSat).filter(x => x < 1e-3).length;
const within1cm = Object.values(perSat).filter(x => x < 1e-5).length;
const report = {
  reference: 'Vallado et al. 2006 SGP4 verification set (tcppver.out)',
  satellites_compared: sats,
  epochs_compared: n,
  propagation_failures_where_reference_has_values: errs.length,
  worst_position_error_km: worstR,
  worst_velocity_error_km_s: worstV,
  satellites_with_max_error_under_1_m: within1m,
  satellites_with_max_error_under_1_cm: within1cm,
  per_satellite_max_position_error_km: perSat,
};
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ...report, per_satellite_max_position_error_km: undefined }, null, 1));

// ---- maneuver propagator checks (orbit-core.js) against closed-form results ----
const OC = require('../orbit-core.js');
const MU = OC.MU, a0 = OC.RE + 420, vc = Math.sqrt(MU / a0);
const s0 = [a0, 0, 0, 0, vc * Math.cos(0.9), vc * Math.sin(0.9)];
const E = st => { const r = Math.hypot(st[0], st[1], st[2]), v2 = st[3] ** 2 + st[4] ** 2 + st[5] ** 2, z = st[2];
  return v2 / 2 - MU / r - MU * OC.J2 * OC.RE ** 2 / (2 * r ** 3) * (1 - 3 * z * z / r / r); };
const tr = OC.propagateNum(s0, 86400, 10);
const drift = Math.abs((E(tr[tr.length - 1]) - E(tr[0])) / E(tr[0]));
// 1 m/s prograde on a 420 km circular orbit: vis-viva says new apogee = a0*(1+e)
const v1 = vc + 0.001, aNew = 1 / (2 / a0 - v1 * v1 / MU), apoNew = 2 * aNew - a0 - OC.RE;
const el = OC.elements(s0.slice(0, 3), [0, (vc + 0.001) * Math.cos(0.9), (vc + 0.001) * Math.sin(0.9)]);
const man = { energy_drift_rel_1day_rk4_10s: drift, prograde_1ms_apogee_km_visviva: apoNew, prograde_1ms_apogee_km_code: el.apogeeKm,
  hohmann_check: 'vis-viva closed form' };
console.log(JSON.stringify(man, null, 1));
const full = JSON.parse(fs.readFileSync(path.join(here, 'results.json'), 'utf8')); full.maneuver_checks = man;
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(full, null, 1));
