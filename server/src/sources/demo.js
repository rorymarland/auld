// Demo mode: simulated buses and trams on real Edinburgh corridors, so the
// live map, departures and leave-time planning all work before you have a
// Travel Tracker key. Clearly labelled as demo data in the UI.

import { alongPath, pathLength, bearing } from '../geo.js';
import { routesState } from './routes.js';

const C = (name, mode, services, stops, count, kmh) => ({ name, mode, services, stops, count, kmh });
const S = (name, lat, lon) => ({ name, lat, lon });

const CORRIDORS = [
  C('Tram', 'tram', ['T50'], [
    S('Edinburgh Airport', 55.948, -3.362), S('Ingliston P&R', 55.94, -3.354), S('Gogarburn', 55.9385, -3.32),
    S('Edinburgh Park Central', 55.9275, -3.3075), S('Saughton', 55.933, -3.255), S('Balgreen', 55.9395, -3.24),
    S('Murrayfield Stadium', 55.9425, -3.231), S('Haymarket', 55.9455, -3.2185), S('West End', 55.949, -3.207),
    S('Princes Street', 55.9515, -3.1985), S('St Andrew Square', 55.955, -3.1915), S('Picardy Place', 55.9575, -3.186),
    S('McDonald Road', 55.9625, -3.181), S('Balfour Street', 55.967, -3.177), S('Foot of the Walk', 55.9705, -3.173),
    S('Port of Leith', 55.9745, -3.17), S('Ocean Terminal', 55.981, -3.176), S('Newhaven', 55.981, -3.195),
  ], 9, 24),
  C('Morningside', 'bus', ['11', '16', '23'], [
    S('Princes Street (Scott Mon.)', 55.9524, -3.1948), S('Lothian Road', 55.9465, -3.2063), S('Tollcross', 55.943, -3.204),
    S('Bruntsfield', 55.937, -3.207), S('Holy Corner', 55.93, -3.2095), S('Morningside Station', 55.923, -3.211),
    S('Braid Hills', 55.916, -3.212),
  ], 14, 17),
  C('Southside', 'bus', ['3', '31', '37'], [
    S('North Bridge', 55.953, -3.188), S('South Bridge', 55.9495, -3.187), S('Nicolson Street', 55.945, -3.186),
    S('Newington', 55.9395, -3.182), S('Cameron Toll', 55.932, -3.172), S('Liberton', 55.926, -3.165), S('Kaimes', 55.918, -3.16),
  ], 14, 16),
  C('Queensferry Road', 'bus', ['41', '43'], [
    S('Charlotte Square', 55.952, -3.206), S('Dean Bridge', 55.954, -3.216), S('Orchard Brae', 55.956, -3.228),
    S('Craigleith Road', 55.9595, -3.245), S('Blackhall', 55.964, -3.265), S('Barnton', 55.968, -3.285),
  ], 8, 20),
  C('Gorgie', 'bus', ['3', '25', '33'], [
    S('Haymarket Station', 55.9455, -3.2185), S('Dalry Road', 55.9405, -3.232), S('Gorgie Road', 55.937, -3.245),
    S('Saughton Mains', 55.933, -3.26), S('Longstone', 55.929, -3.28), S('Wester Hailes', 55.924, -3.3),
  ], 10, 18),
  C('Portobello', 'bus', ['26', '44'], [
    S('Leith Street', 55.956, -3.186), S('London Road', 55.957, -3.175), S('Meadowbank', 55.9555, -3.162),
    S('Jock’s Lodge', 55.954, -3.145), S('Portobello High St', 55.953, -3.125), S('Joppa', 55.953, -3.11),
  ], 10, 19),
  C('Leith', 'bus', ['22', '25'], [
    S('Elm Row', 55.959, -3.184), S('Pilrig', 55.964, -3.18), S('Foot of the Walk', 55.97, -3.173),
    S('Leith Links', 55.976, -3.168), S('Commercial Street', 55.979, -3.188), S('Newhaven Harbour', 55.979, -3.205),
  ], 9, 15),
  C('Corstorphine', 'bus', ['12', '26', '31'], [
    S('Princes Street (west)', 55.9515, -3.199), S('West Coates', 55.946, -3.216), S('Roseburn', 55.944, -3.23),
    S('Balgreen Road', 55.942, -3.25), S('Corstorphine', 55.941, -3.275), S('Gyle Centre', 55.94, -3.295),
  ], 12, 18),
  C('Stockbridge', 'bus', ['24', '29', '36'], [
    S('Hanover Street', 55.9545, -3.196), S('Dundas Street', 55.959, -3.203), S('Stockbridge', 55.9605, -3.21),
    S('Comely Bank', 55.962, -3.223), S('Craigleith', 55.965, -3.235),
  ], 8, 15),
];

const lengths = CORRIDORS.map((c) => pathLength(c.stops));
const START = Date.now();

// Each simulated vehicle ping-pongs along its corridor. Position is a pure
// function of time, so departures can be predicted exactly.
const VEHICLES = CORRIDORS.flatMap((c, ci) =>
  Array.from({ length: c.count }, (_, k) => ({
    id: `demo-${ci}-${k}`,
    fleet: String(100 + ci * 40 + k),
    corridor: ci,
    service: c.services[k % c.services.length],
    mode: c.mode,
    // staggered so opposite directions don't travel in pairs; one Southside 3
    // deliberately shadows another so bunching shows up in demo mode
    offset: ci === 2 && k === 3 ? (0.25 + ((ci * 7) % 5) / 10) / c.count + 0.012 : (k + 0.25 + ((ci * 7) % 5) / 10) / c.count,
    speed: (c.kmh * (ci === 2 && k === 3 ? 0.85 : 0.85 + ((k * 37) % 30) / 100) * 1000) / 3600, // m/s
    block: `D${ci}${k}`,
  })),
);

function phase(v, t) {
  const L = lengths[v.corridor];
  const cycles = (v.speed * (t - START)) / 1000 / L + v.offset * 2;
  const p = ((cycles % 2) + 2) % 2;
  return p; // 0..1 outbound, 1..2 inbound
}

function position(v, t) {
  const p = phase(v, t);
  const pts = CORRIDORS[v.corridor].stops;
  const outbound = p < 1;
  const f = outbound ? p : 2 - p;
  const pos = alongPath(pts, f);
  return { ...pos, heading: outbound ? pos.heading : (pos.heading + 180) % 360, outbound };
}

// A couple of vehicles are "missing" so ghost buses have something to show.
const GHOSTS = new Set(['demo-1-3', 'demo-2-7']);

export function demoVehicles(t = Date.now()) {
  return VEHICLES.filter((v) => !GHOSTS.has(v.id)).map((v) => {
    const p = position(v, t);
    return {
      id: v.id,
      fleet: v.fleet,
      lat: p.lat,
      lon: p.lon,
      heading: p.heading,
      service: v.service,
      operator: v.mode === 'tram' ? 'EDTR' : 'LOTH',
      mode: v.mode,
      direction: p.outbound ? 'outbound' : 'inbound',
      delayS: ((v.fleet * 13) % 240) - 60,
      journeyId: `${v.block}-${p.outbound ? 'o' : 'i'}`,
      block: v.block,
      updated: t,
      demo: true,
    };
  });
}

export function demoGhosts(t = Date.now()) {
  return VEHICLES.filter((v) => GHOSTS.has(v.id)).map((v) => {
    const p = position(v, t);
    return { service: v.service, mode: v.mode, lat: p.lat, lon: p.lon, heading: p.heading, block: v.block, reason: 'Scheduled, but not reporting' };
  });
}

export function demoStops() {
  const seen = new Map();
  CORRIDORS.forEach((c, ci) =>
    c.stops.forEach((s, si) => {
      const code = `DEMO${ci}${String(si).padStart(2, '0')}`;
      seen.set(code, { code, name: s.name, lat: s.lat, lon: s.lon, demo: true });
    }),
  );
  return [...seen.values()];
}

export function demoDepartures(code, now = Date.now()) {
  const m = /^DEMO(\d)(\d{2})$/.exec(code);
  if (!m) return { code, name: 'Unknown stop', notices: [], departures: [], fetchedAt: new Date(now).toISOString() };
  const ci = +m[1];
  const si = +m[2];
  const c = CORRIDORS[ci];
  const L = lengths[ci];
  const target = pathLength(c.stops.slice(0, si + 1)) / L; // fraction along corridor
  const deps = [];
  for (const v of VEHICLES.filter((x) => x.corridor === ci)) {
    const p = phase(v, now);
    // phase positions where this vehicle passes the stop: outbound at target, inbound at 2-target
    const hits = [];
    if (si < c.stops.length - 1) hits.push(target); // outbound (not at the far terminus)
    if (si > 0) hits.push(2 - target); // inbound (not back at the start)
    for (const hit of hits) {
      let dp = hit - p;
      while (dp < 0) dp += 2;
      for (let lap = 0; lap < 2; lap++) {
        const secs = ((dp + lap * 2) * L) / v.speed;
        if (secs > 90 * 60) continue;
        const outbound = hit < 1;
        const live = !GHOSTS.has(v.id);
        const expected = new Date(now + secs * 1000);
        deps.push({
          service: v.service,
          operator: v.mode === 'tram' ? 'EDTR' : 'LOTH',
          destination: outbound ? c.stops.at(-1).name : c.stops[0].name,
          scheduled: new Date(expected - (((+v.fleet * 7) % 4) - 1) * 60000).toISOString(),
          expected: expected.toISOString(),
          live,
          minutes: Math.round(secs / 60),
          delayMin: ((+v.fleet * 7) % 4) - 1,
          status: null,
          cancelled: false,
          journeyId: `${v.block}-${outbound ? 'o' : 'i'}-${lap}`,
          mode: v.mode,
        });
      }
    }
  }
  deps.sort((a, b) => a.minutes - b.minutes);
  return {
    code,
    name: c.stops[si].name,
    notices: ci === 2 ? ['Demo notice: diversion via Clerk Street this weekend.'] : [],
    departures: deps.slice(0, 12),
    fetchedAt: new Date(now).toISOString(),
    demo: true,
  };
}


// ---------------------------------------------------------------- demo on real roads
//
// Once route shapes have been downloaded from OpenStreetMap, the demo buses
// and trams drive the real routes instead of the straight-line corridors.

let sim = { src: null, vehicles: [], ghosts: new Set() };
const KLON = 111320 * Math.cos((55.95 * Math.PI) / 180);
const segLen = (a, b) => Math.hypot((a[0] - b[0]) * KLON, (a[1] - b[1]) * 111320);

function prepared(line) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + segLen(line[i - 1], line[i]));
  return { line, cum, L: cum.at(-1) };
}

function pointAt(p, m) {
  const { line, cum } = p;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= m) lo = mid;
    else hi = mid;
  }
  const f = cum[hi] === cum[lo] ? 0 : (m - cum[lo]) / (cum[hi] - cum[lo]);
  const a = line[lo], b = line[hi];
  return { lon: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, heading: bearing({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] }) };
}

function buildSim() {
  const { routes } = routesState();
  if (!routes.length) return null;
  if (sim.src === routes) return sim;
  const best = new Map();
  for (const r of routes) {
    const key = r.mode === 'tram' ? 'TRAM' : r.service;
    for (const l of r.lines) {
      const p = prepared(l);
      if (p.L > 2500 && (!best.has(key) || best.get(key).p.L < p.L)) best.set(key, { p, mode: r.mode, service: r.service });
    }
  }
  const entries = [...best.entries()].sort((a, b) => (a[0] === 'TRAM' ? -1 : b[0] === 'TRAM' ? 1 : b[1].p.L - a[1].p.L)).slice(0, 32);
  const vehicles = [];
  entries.forEach(([key, { p, mode, service }], si) => {
    const n = mode === 'tram' ? 7 : Math.max(2, Math.min(5, Math.round(p.L / 3500)));
    for (let k = 0; k < n; k++) {
      const bunchedTwin = si === 1 && k === 1;
      vehicles.push({
        id: `demo-r-${key}-${k}`,
        fleet: String(200 + si * 10 + k),
        service: mode === 'tram' ? 'T50' : service,
        mode,
        p,
        offset: bunchedTwin ? (0.3 / n) + 0.006 : (k + 0.3 + ((si * 7) % 5) / 10) / n,
        speed: ((mode === 'tram' ? 24 : bunchedTwin ? 17 : 15 + ((k * 37 + si * 11) % 13)) * 1000) / 3600,
        block: `R${si}-${k}`,
      });
      if (bunchedTwin) vehicles.at(-1).speed = vehicles.at(-2).speed;
    }
  });
  const ghosts = new Set(vehicles.length >= 20 ? [vehicles[9].id, vehicles[17].id] : []);
  sim = { src: routes, vehicles, ghosts };
  return sim;
}

function simPosition(v, t) {
  const cycles = (v.speed * (t - START)) / 1000 / v.p.L + v.offset * 2;
  const ph = ((cycles % 2) + 2) % 2;
  const outbound = ph < 1;
  const pos = pointAt(v.p, (outbound ? ph : 2 - ph) * v.p.L);
  return { ...pos, heading: outbound ? pos.heading : (pos.heading + 180) % 360, outbound };
}

function routeVehicles(s, t) {
  return s.vehicles
    .filter((v) => !s.ghosts.has(v.id))
    .map((v) => {
      const p = simPosition(v, t);
      return {
        id: v.id, fleet: v.fleet, lat: p.lat, lon: p.lon, heading: p.heading, service: v.service,
        operator: v.mode === 'tram' ? 'EDTR' : 'LOTH', mode: v.mode, direction: p.outbound ? 'outbound' : 'inbound',
        delayS: ((+v.fleet * 13) % 240) - 60, journeyId: `${v.block}-${p.outbound ? 'o' : 'i'}`, block: v.block, updated: t, demo: true,
      };
    });
}

const corridorVehicles = demoVehicles;
const corridorGhosts = demoGhosts;
export { corridorVehicles };

export function demoVehiclesLive(t = Date.now()) {
  const s = buildSim();
  return s ? routeVehicles(s, t) : corridorVehicles(t);
}

export function demoGhostsLive(t = Date.now()) {
  const s = buildSim();
  if (!s) return corridorGhosts(t);
  return s.vehicles.filter((v) => s.ghosts.has(v.id)).map((v) => {
    const p = simPosition(v, t);
    return { service: v.service, mode: v.mode, lat: p.lat, lon: p.lon, heading: p.heading, block: v.block, reason: 'Scheduled, but not reporting' };
  });
}
