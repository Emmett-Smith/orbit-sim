// Runs the avoidance search off the page's main thread, so the view keeps moving.
importScripts('vendor/satellite.min.js', 'orbit-core.js');
onmessage = ({ data }) => {
  const OC = self.OrbitCore, cat = OC.parseTLE(data.tle, 'all'), obj = cat.find(o => o.norad === data.norad);
  const r = OC.planAvoidance(obj, cat, new Date(data.t0), data.hours, { targetKm: data.target });
  const slim = s => s && s.events.slice(0, 200).map(e => ({ norad: e.other.norad, tca: +e.tca, missKm: e.missKm, vrelKmS: e.vrelKmS }));
  postMessage(r && { found: r.found, dv: r.dv, rounds: r.rounds, before: slim(r.before), after: slim(r.after), screened: (r.after || r.before).screened, total: cat.length });
};
