// Live network: chooses real Travel Tracker data or demo mode, polls vehicles,
// keeps the replay history and the "city pulse", and works out ghost buses.

import { config } from './config.js';
import { db, getSettings } from './db.js';
import { publish } from './hub.js';
import { warnOnce } from './http.js';
import { hmToMinutes, localParts } from './time.js';
import { lerp, haversine, bearing } from './geo.js';
import * as tracker from './sources/tracker.js';
import * as demo from './sources/demo.js';

export const isDemo = () => !config.tracker.key || config.tracker.forceDemo;

const state = { vehicles: [], bunches: [], updated: 0, error: null };
export const vehicleState = () => ({ ...state, demo: isDemo(), interval: config.tracker.vehicleIntervalS });

export async function getStops() {
  return isDemo() ? demo.demoStops() : tracker.getStops();
}

export async function getDepartures(code) {
  return isDemo() ? demo.demoDepartures(code) : tracker.getDepartures(code);
}

export async function nearbyStops(point, radiusM = 600, limit = 12) {
  const { haversine } = await import('./geo.js');
  const stops = await getStops();
  return stops
    .map((s) => ({ ...s, distance: Math.round(haversine(point, s)) }))
    .filter((s) => s.distance <= radiusM)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

// ---------------------------------------------------------------- polling

let lastSample = 0;

// Short in-memory history per vehicle: gives new pages instant trails and
// lets us work out speed and bus bunching.
const history = new Map(); // id -> [{ t, lat, lon }]
const HISTORY_MS = 4 * 60e3;

function remember(vehicles, t) {
  const seen = new Set();
  for (const v of vehicles) {
    seen.add(v.id);
    let h = history.get(v.id);
    if (!h) history.set(v.id, (h = []));
    const last = h.at(-1);
    if (last && haversine(last, v) > 1500) h.length = 0; // teleport: start afresh
    h.push({ t, lat: v.lat, lon: v.lon });
    while (h.length && h[0].t < t - HISTORY_MS) h.shift();
    const prev = h.length > 1 ? h[h.length - 2] : null;
    v.speedKmh = prev ? Math.round((haversine(prev, v) / ((t - prev.t) / 1000)) * 3.6) : null;
  }
  for (const id of history.keys()) if (!seen.has(id)) history.delete(id);
}

export function recentTrails() {
  const trails = {};
  for (const [id, h] of history) if (h.length > 1) trails[id] = h.map((p) => [p.lon, p.lat, p.t]);
  return { now: Date.now(), trails };
}

// Bus bunching: two vehicles on the same service, going the same way, close
// together. The classic "nothing for 20 minutes, then three at once".
export function findBunches(vehicles, maxM = 350) {
  const groups = new Map();
  for (const v of vehicles) {
    if (v.mode === 'tram' || !v.service) continue;
    const key = `${v.service}|${v.direction || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  const out = [];
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const d = haversine(a, b);
        if (d > maxM || d < 5) continue;
        // without a direction field, require similar headings
        if (!a.direction && a.heading != null && b.heading != null) {
          const diff = Math.abs(((a.heading - b.heading + 540) % 360) - 180);
          if (diff > 50) continue;
        }
        out.push({ service: a.service, a: a.id, b: b.id, distance: Math.round(d), lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 });
      }
    }
  }
  return out;
}

async function poll() {
  try {
    const vehicles = isDemo() ? demo.demoVehiclesLive() : await tracker.fetchVehicles();
    const now = Date.now();
    remember(vehicles, now);
    state.vehicles = vehicles;
    state.updated = now;
    state.error = null;
    state.bunches = findBunches(vehicles);
    publish('vehicles', { vehicles, bunches: state.bunches, updated: state.updated, demo: isDemo(), interval: config.tracker.vehicleIntervalS });
    recordPulse(vehicles.length);
    if (Date.now() - lastSample >= config.replay.sampleS * 1000) {
      lastSample = Date.now();
      recordPositions(vehicles);
    }
  } catch (e) {
    state.error = e.message;
    warnOnce('vehicles', `Vehicle poll failed: ${e.message}`);
    publish('vehicles-error', { error: 'Live vehicle feed unavailable right now', at: Date.now() }, { remember: false });
  }
}

export function startTransit() {
  poll();
  setInterval(poll, config.tracker.vehicleIntervalS * 1000);
  setInterval(pruneHistory, 3600e3);
}

// ---------------------------------------------------------------- replay history

const insertPos = db.prepare('INSERT INTO positions (t, id, lat, lon, svc, mode) VALUES (?, ?, ?, ?, ?, ?)');

function recordPositions(vehicles) {
  const t = Math.floor(Date.now() / 1000);
  db.exec('BEGIN');
  try {
    for (const v of vehicles) insertPos.run(t, v.id, +v.lat.toFixed(5), +v.lon.toFixed(5), v.service, v.mode);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    warnOnce('replay', `Could not store replay positions: ${e.message}`);
  }
}

function pruneHistory() {
  const cutoff = Math.floor(Date.now() / 1000) - config.replay.hours * 3600;
  db.prepare('DELETE FROM positions WHERE t < ?').run(cutoff);
  db.prepare('DELETE FROM pulse WHERE t < ?').run(cutoff - 6 * 86400);
}

// Trips for deck.gl's TripsLayer: one path per vehicle with timestamps.
export function replay(hours = 3) {
  const span = Math.min(Math.max(hours, 0.5), config.replay.hours);
  const to = Math.floor(Date.now() / 1000);
  const from = to - span * 3600;
  const step = span > 6 ? 300 : span > 3 ? 120 : config.replay.sampleS; // keep payloads small
  const rows = db
    .prepare('SELECT t, id, lat, lon, svc, mode FROM positions WHERE t >= ? AND (t - ?) % ? < ? ORDER BY id, t')
    .all(from, from, step, config.replay.sampleS);
  const trips = new Map();
  for (const r of rows) {
    let trip = trips.get(r.id);
    if (!trip) trips.set(r.id, (trip = { id: r.id, service: r.svc, mode: r.mode, path: [], timestamps: [] }));
    const prevT = trip.timestamps.at(-1);
    if (prevT !== undefined && r.t - prevT > step * 4) {
      // a long gap (vehicle off-service): start a new segment
      trips.set(`${r.id}@${r.t}`, (trip = { id: r.id, service: r.svc, mode: r.mode, path: [], timestamps: [] }));
    }
    trip.path.push([r.lon, r.lat]);
    trip.timestamps.push(r.t - from);
  }
  return { from, to, step, trips: [...trips.values()].filter((t) => t.path.length > 1) };
}

// ---------------------------------------------------------------- pulse (vehicles in service over time)

let bucket = { t: 0, sum: 0, n: 0 };
const BUCKET_S = 300;

function recordPulse(count) {
  const t = Math.floor(Date.now() / 1000 / BUCKET_S) * BUCKET_S;
  if (bucket.t !== t) {
    if (bucket.n) db.prepare('INSERT OR REPLACE INTO pulse (t, count) VALUES (?, ?)').run(bucket.t, Math.round(bucket.sum / bucket.n));
    bucket = { t, sum: 0, n: 0 };
  }
  bucket.sum += count;
  bucket.n += 1;
}

export function pulse(hours = 24) {
  const from = Math.floor(Date.now() / 1000) - hours * 3600;
  const rows = db.prepare('SELECT t, count FROM pulse WHERE t >= ? ORDER BY t').all(from);
  if (bucket.n) rows.push({ t: bucket.t, count: Math.round(bucket.sum / bucket.n) });
  return { now: state.vehicles.length, series: rows };
}

// ---------------------------------------------------------------- ghost buses

export async function ghosts() {
  if (isDemo()) return demo.demoGhostsLive();
  const services = getSettings().favouriteServices;
  if (!services.length) return [];
  const stops = new Map((await tracker.getStops()).map((s) => [s.code, s]));
  const live = new Set(state.vehicles.map((v) => `${v.service}|${v.block}`));
  const nowMin = localParts().minutesOfDay;
  const out = [];
  for (const service of services.slice(0, 8)) {
    let trips;
    try {
      trips = await tracker.getTimetable(`${service}|LOTH`);
    } catch (e) {
      warnOnce(`tt-${service}`, `Timetable for ${service} unavailable: ${e.message}`);
      continue;
    }
    for (const trip of trips) {
      const s = hmToMinutes(trip.start);
      const e = hmToMinutes(trip.end);
      if (s === null || e === null || nowMin < s || nowMin > e) continue;
      if (trip.block && live.has(`${service}|${trip.block}`)) continue;
      const pos = expectedPosition(trip.events, stops, nowMin);
      if (pos) out.push({ service, mode: 'bus', ...pos, block: trip.block, reason: 'Scheduled, but not reporting' });
    }
  }
  return out;
}

function expectedPosition(events, stops, nowMin) {
  const pts = events
    .map((ev) => ({ t: hmToMinutes(ev.time), stop: stops.get(ev.code) }))
    .filter((p) => p.t !== null && p.stop);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (nowMin >= a.t && nowMin <= b.t) {
      const f = b.t === a.t ? 0 : (nowMin - a.t) / (b.t - a.t);
      return lerp(a.stop, b.stop, f);
    }
  }
  return null;
}
