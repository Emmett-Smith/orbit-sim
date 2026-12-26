// Orbit core: TLE parsing, SGP4 wrappers, conjunction screening, and a
// maneuver propagator (RK4, two-body + J2). Works in the browser (window.OrbitCore)
// and in Node (require('./orbit-core.js')).
(function (root, factory) {
  const sat = (typeof module !== 'undefined') ? require('./vendor/satellite.min.js') : root.satellite;
  const api = factory(sat);
  if (typeof module !== 'undefined') module.exports = api; else root.OrbitCore = api;
})(typeof self !== 'undefined' ? self : this, function (sat) {
  const MU = 398600.4418;      // km^3/s^2 (WGS-84)
  const RE = 6378.137;         // km
  const J2 = 1.08262668e-3;

  function parseTLE(text, group) {
    const lines = text.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.length);
    const out = [];
    for (let i = 0; i + 2 < lines.length + 1; i++) {
      if (lines[i + 1] && lines[i + 1].startsWith('1 ') && lines[i + 2] && lines[i + 2].startsWith('2 ')) {
        const name = lines[i].trim();
        const l1 = lines[i + 1], l2 = lines[i + 2];
        const rec = sat.twoline2satrec(l1, l2);
        if (rec.error === 0) {
          const n = rec.no * 1440 / (2 * Math.PI);           // rev/day
          const a = Math.pow(MU / Math.pow(rec.no / 60, 2), 1 / 3);
          out.push({
            name, group, l1, l2, rec,
            norad: parseInt(l1.slice(2, 7)),
            incDeg: rec.inclo * 180 / Math.PI,
            ecc: rec.ecco, revPerDay: n, periodMin: 1440 / n,
            perigeeKm: a * (1 - rec.ecco) - RE, apogeeKm: a * (1 + rec.ecco) - RE,
          });
        }
        i += 2;
      }
    }
    return out;
  }

  function posVel(obj, date) {
    const pv = sat.propagate(obj.rec, date);
    if (!pv || !pv.position || isNaN(pv.position.x)) return null;
    return pv;
  }

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = a => Math.hypot(a[0], a[1], a[2]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const v3 = p => [p.x, p.y, p.z];

  // Position of obj at date, optionally with a maneuver offset applied.
  function position(obj, date, man) {
    const pv = posVel(obj, date);
    if (!pv) return null;
    let r = v3(pv.position);
    if (man && man.obj === obj && date.getTime() >= man.t0.getTime()) r = add(r, man.offsetAt(date));
    return r;
  }

  // Screen one primary against candidates over [t0, t0+hours].
  // Apogee/perigee filter, coarse sampling, then golden-section refinement.
  function screen(primary, candidates, t0, hours, opts = {}) {
    const pad = opts.padKm ?? 25, step = opts.stepSec ?? 60, report = opts.reportKm ?? 50, man = opts.man;
    const pLo = primary.perigeeKm - pad, pHi = primary.apogeeKm + pad;
    const filt = candidates.filter(c => c !== primary && c.apogeeKm >= pLo && c.perigeeKm <= pHi);
    const N = Math.floor(hours * 3600 / step);
    const P = [];
    // One extra sample at each end, so a pass near the edge of the window still has neighbours to compare.
    for (let k = -1; k <= N + 1; k++) P[k + 1] = position(primary, new Date(t0.getTime() + k * step * 1000), man);
    const events = [];
    const dist = (c, ms) => {
      const d = new Date(ms); const a = position(primary, d, man), b = position(c, d, man);
      return a && b ? norm(sub(a, b)) : Infinity;
    };
    for (const c of filt) {
// Skip docked objects (within 5 km for the whole window before any burn): they move with the primary.
      const gap = ms => { const d = new Date(ms), a = position(primary, d), b = position(c, d); return a && b ? norm(sub(a, b)) : Infinity; };
      if ([0, 0.5, 1].every(f => gap(t0.getTime() + f * N * step * 1000) < 5)) continue;
      let prev2 = Infinity, prev1 = Infinity;
      for (let k = -1; k <= N + 1; k++) {
        if (!P[k + 1]) { prev2 = prev1; prev1 = Infinity; continue; }
        const pv = posVel(c, new Date(t0.getTime() + k * step * 1000));
        const d = pv ? norm(sub(P[k + 1], v3(pv.position))) : Infinity;
        if (prev1 < prev2 && prev1 <= d && prev1 < report + 8 * step) {
          // refine minimum in [k-2, k] samples
          let lo = t0.getTime() + (k - 2) * step * 1000, hi = t0.getTime() + k * step * 1000;
          const g = 0.6180339887;
          let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = dist(c, x1), f2 = dist(c, x2);
          for (let it = 0; it < 40 && hi - lo > 1; it++) {
            if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = dist(c, x1); }
            else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = dist(c, x2); }
          }
          const tca = (lo + hi) / 2, miss = dist(c, tca);
          if (miss < report && tca >= t0.getTime() && tca <= t0.getTime() + hours * 3600e3) {
            const d0 = new Date(tca), pa = posVel(primary, d0), pb = posVel(c, d0);
            const vrel = pa && pb ? norm(sub(v3(pa.velocity), v3(pb.velocity))) : NaN;
            events.push({ other: c, tca: d0, missKm: miss, vrelKmS: vrel,
              rel: sub(position(primary, d0, man), v3(pb.position)), vrel: sub(v3(pa.velocity), v3(pb.velocity)) });
          }
        }
        prev2 = prev1; prev1 = d;
      }
    }
    events.sort((a, b) => a.missKm - b.missKm);
    return { events, screened: filt.length, total: candidates.length };
  }

  // ---- maneuver propagation: two-body + J2, RK4 ----
  function accel(r) {
    const x = r[0], y = r[1], z = r[2], r2 = x * x + y * y + z * z, rn = Math.sqrt(r2);
    const k = -MU / (r2 * rn);
    const f = 1.5 * J2 * MU * RE * RE / (r2 * r2 * rn), zz = 5 * z * z / r2;
    return [k * x + f * x * (zz - 1), k * y + f * y * (zz - 1), k * z + f * z * (zz - 3)];
  }
  function rk4(s, h) {
    const d = st => { const a = accel(st); return [st[3], st[4], st[5], a[0], a[1], a[2]]; };
    const k1 = d(s);
    const k2 = d(s.map((v, i) => v + h / 2 * k1[i]));
    const k3 = d(s.map((v, i) => v + h / 2 * k2[i]));
    const k4 = d(s.map((v, i) => v + h * k3[i]));
    return s.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  function propagateNum(s0, seconds, h = 10) {
    const out = [s0.slice()]; let s = s0.slice();
    const n = Math.ceil(seconds / h);
    for (let i = 0; i < n; i++) { s = rk4(s, h); out.push(s); }
    return out;
  }
  // RTN unit vectors from state
  function rtn(r, v) {
    const R = scale(r, 1 / norm(r)); const h = cross(r, v); const N = scale(h, 1 / norm(h)); const T = cross(N, R);
    return { R, T, N };
  }
  function elements(r, v) {
    const rn = norm(r), vn = norm(v);
    const a = 1 / (2 / rn - vn * vn / MU);
    const h = cross(r, v);
    const evec = sub(scale(cross(v, h), 1 / MU), scale(r, 1 / rn));
    const e = norm(evec);
    return { a, e, incDeg: Math.acos(h[2] / norm(h)) * 180 / Math.PI, perigeeKm: a * (1 - e) - RE, apogeeKm: a * (1 + e) - RE, periodMin: 2 * Math.PI * Math.sqrt(a * a * a / MU) / 60 };
  }
  // Plan a maneuver: dv in m/s (RTN) applied at t0. Offset = num(maneuvered) - num(baseline),
  // added on top of SGP4 so the background model (drag etc.) stays SGP4's.
  function planManeuver(obj, t0, dvR, dvT, dvN, hours) {
    const pv = posVel(obj, t0); if (!pv) return null;
    const r = v3(pv.position), v = v3(pv.velocity);
    const { R, T, N } = rtn(r, v);
    const dv = add(add(scale(R, dvR / 1000), scale(T, dvT / 1000)), scale(N, dvN / 1000));
    const h = 10, secs = hours * 3600;
    const base = propagateNum([...r, ...v], secs, h);
    const burn = propagateNum([...r, ...add(v, dv)], secs, h);
    const offsets = base.map((s, i) => sub(burn[i].slice(0, 3), s.slice(0, 3)));
    const before = elements(r, v), after = elements(r, add(v, dv));
    return {
      obj, t0, dvMS: [dvR, dvT, dvN], dvMag: Math.hypot(dvR, dvT, dvN), before, after,
      offsetAt(date) {
        const dt = (date.getTime() - t0.getTime()) / 1000;
        if (dt <= 0) return [0, 0, 0];
        const i = Math.min(Math.floor(dt / h), offsets.length - 2), f = Math.min(1, dt / h - i);
        const a = offsets[i], b = offsets[i + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      },
    };
  }

  // Smallest along-track burn at t0 that keeps every pass in the window at least targetKm away.
  // A small burn's offset grows linearly with its size, so one 1 m/s run gives every candidate.
  // At each known pass the new miss distance is the part of (relative position + offset)
  // perpendicular to the relative velocity. The winner is then screened again in full, because
  // the new path can meet objects that were never close before; any it meets are added and we retry.
  function planAvoidance(obj, candidates, t0, hours, opts = {}) {
    const target = opts.targetKm ?? 25, maxDv = opts.maxDvMS ?? 2, step = opts.stepMS ?? 0.02;
    const before = screen(obj, candidates, t0, hours, { reportKm: 300, padKm: 60 });
    const known = before.events.slice();
    const unit = planManeuver(obj, t0, 0, 1, 0, hours);
    if (!unit) return null;
    const missWith = (e, dv) => {
      const p = add(e.rel, scale(unit.offsetAt(e.tca), dv - (e.dv0 || 0))), u = scale(e.vrel, 1 / norm(e.vrel));
      return norm(sub(p, scale(u, p[0] * u[0] + p[1] * u[1] + p[2] * u[2])));
    };
    const tried = new Set();
    for (let round = 1; round <= 12; round++) {
      let dv = null;
      for (let k = 0; k * step <= maxDv + 1e-9 && dv === null; k++) for (const s of k ? [1, -1] : [1]) {
        const c = +(s * k * step).toFixed(4);
        if (!tried.has(c) && known.every(e => missWith(e, c) >= target)) { dv = c; break; }
      }
      if (dv === null) break;
      tried.add(dv);
      const man = planManeuver(obj, t0, 0, dv, 0, hours);
      const after = screen(obj, candidates, t0, hours, { reportKm: 100, padKm: 60, man });
      const closest = after.events[0] ? after.events[0].missKm : Infinity;
      if (closest >= target) return { found: true, dv, man, before, after, rounds: round };
      for (const e of after.events) if (e.missKm < target) known.push(Object.assign({ dv0: dv }, e));
    }
    // Nothing reaches the target. Give the burn whose worst pass is the least bad.
    let best = 0, bestMiss = -1;
    for (let k = 0; k * step <= maxDv + 1e-9; k++) for (const s of k ? [1, -1] : [1]) {
      const c = +(s * k * step).toFixed(4); let m = Infinity; for (const e of known) { m = Math.min(m, missWith(e, c)); if (m <= bestMiss) break; }
      if (m > bestMiss + 0.05) { bestMiss = m; best = c; }
    }
    const man = planManeuver(obj, t0, 0, best, 0, hours);
    return { found: false, dv: best, man, before, after: screen(obj, candidates, t0, hours, { reportKm: 100, padKm: 60, man }), rounds: tried.size + 1 };
  }

  return { planAvoidance, MU, RE, J2, parseTLE, posVel, position, screen, planManeuver, propagateNum, elements, rtn, norm, sub };
});
