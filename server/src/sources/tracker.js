// Edinburgh Travel Tracker Open API (City of Edinburgh Council, hosted by Trapeze).
// Request a free key at edinburghtraveltracker.com ("API Keys") and put it in
// TRACKER_API_KEY. Without a key Auld falls back to demo mode (see demo.js).

import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';
import { fetchJson, cached, warnOnce, HttpError } from '../http.js';
import { parseStamp, todayLocal } from '../time.js';
import { haversine, bearing } from '../geo.js';
import { record, note } from '../diag.js';

const T = config.tracker;

// Rate limiting: if the API says slow down, every call waits it out.
let backoffUntil = 0;
export class RateLimited extends Error {}

async function api(path, label = 'tracker') {
  if (Date.now() < backoffUntil) throw new RateLimited(`Rate limited; retrying after ${new Date(backoffUntil).toISOString()}`);
  try {
    const doc = await fetchJson(`${T.base}${path}`, {
      headers: { 'Ocp-Apim-Subscription-Key': T.key },
      timeoutMs: 20000,
    });
    record(label, true);
    return doc;
  } catch (e) {
    if (e instanceof HttpError && e.status === 429) {
      const wait = Math.min(600, Math.max(30, e.retryAfterS ?? 60));
      backoffUntil = Date.now() + wait * 1000;
      warnOnce('tracker-429', `Travel Tracker rate limit hit; pausing calls for ${Math.round(wait)} s.`);
    }
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
      warnOnce('tracker-auth', 'Travel Tracker rejected the key (401/403). Check TRACKER_API_KEY.');
    }
    record(label, false, { error: e instanceof HttpError ? `HTTP ${e.status}` : e.message });
    throw e;
  }
}

export const trackerState = () => ({ backoffUntil: backoffUntil > Date.now() ? backoffUntil : null });

// Trams: by operator code, or a tram-style service name in case they come
// through under another operator.
export const isTram = (operator, service) => operator === 'EDTR' || /^(T\d+|TRAMS?)$/i.test(service || '');

// ---------------------------------------------------------------- vehicles

const lastPos = new Map(); // id -> { lat, lon, heading }
const badOperators = new Map(); // operator -> time it failed

export async function fetchVehicles() {
  const all = [];
  for (const op of T.operators) {
    const failedAt = badOperators.get(op);
    if (failedAt && Date.now() - failedAt < 3600e3) continue;
    try {
      const list = await api(`/vehiclestatus/vehiclestatusextended?operator=${encodeURIComponent(op)}&onTripOnly=true&timeFormat=Local`, 'tracker:vehicles');
      const n = Array.isArray(list) ? list.length : 0;
      if (n) all.push(...list);
      note('tracker:vehicles', { [`operator ${op}`]: `${n} vehicles` });
    } catch (e) {
      if (e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 429) {
        badOperators.set(op, Date.now());
        note('tracker:vehicles', { [`operator ${op}`]: `rejected (HTTP ${e.status}), retrying hourly` });
        warnOnce(`op-${op}`, `Tracker: operator ${op} rejected (${e.status}); skipping it for an hour.`);
      } else {
        throw e;
      }
    }
  }
  const seen = new Set();
  const out = [];
  for (const v of all) {
    const lat = v?.coordinate?.latitude;
    const lon = v?.coordinate?.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const id = String(v.id ?? v.fleetno);
    if (seen.has(id)) continue;
    seen.add(id);
    const prev = lastPos.get(id);
    let heading = prev?.heading ?? null;
    if (prev && haversine(prev, { lat, lon }) > 8) heading = bearing(prev, { lat, lon });
    lastPos.set(id, { lat, lon, heading });
    const service = String(v.publicservicename || '').trim();
    out.push({
      id,
      fleet: v.fleetno || null,
      lat,
      lon,
      heading,
      service,
      operator: v.operator || null,
      mode: isTram(v.operator, service) ? 'tram' : 'bus',
      direction: v.direction || null,
      delayS: Number.isFinite(v.delay) ? v.delay : null,
      journeyId: v.journeyid || null,
      block: v.block || null,
      updated: parseStamp(v.lastupdate)?.getTime() ?? Date.now(),
    });
  }
  // forget vehicles not seen for a while
  if (lastPos.size > out.length * 3) for (const id of lastPos.keys()) if (!seen.has(id)) lastPos.delete(id);
  return out;
}

// ---------------------------------------------------------------- stops (cached per day, on disk too)

let stopsCache = { date: null, stops: [] };

export async function getStops() {
  const today = todayLocal();
  if (stopsCache.date === today && stopsCache.stops.length) return stopsCache.stops;
  const file = join(config.dataDir, `stops-${today}.json`);
  try {
    const stops = JSON.parse(readFileSync(file, 'utf8'));
    if (stops.length) return (stopsCache = { date: today, stops }).stops;
  } catch {
    /* not cached yet */
  }
  try {
    const doc = await api(`/stops/GetActiveStops?Date=${today}&FullDetails=true`, 'tracker:stops');
    const stops = (doc?.stops || [])
      .filter((s) => s.atcocode && s.coordinate)
      .map((s) => ({
        code: s.atcocode,
        sms: s.NaPTAN || s.NAPTAN || null,
        name: s.name,
        lat: s.coordinate.latitude,
        lon: s.coordinate.longitude,
      }));
    if (stops.length) {
      writeFileSync(file, JSON.stringify(stops));
      for (const f of readdirSync(config.dataDir)) {
        if (/^stops-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f !== `stops-${today}.json`) unlinkSync(join(config.dataDir, f));
      }
      stopsCache = { date: today, stops };
    }
    return stops;
  } catch (e) {
    warnOnce('stops', `Tracker: could not load stops (${e.message}).`);
    return stopsCache.stops; // yesterday's list is better than nothing
  }
}

// ---------------------------------------------------------------- departures

function normaliseStopEvents(stop, now = new Date()) {
  const events = (stop?.events || []).map((ev) => {
    const scheduled = parseStamp(ev.scheduledeparturetime || ev.schedulearrivaltime, now);
    let expected = null;
    let live = false;
    if (typeof ev.departuretime === 'number') {
      expected = new Date(now.getTime() + ev.departuretime * 1000);
      live = true;
    } else if (ev.departuretime) {
      expected = parseStamp(ev.departuretime, now);
      live = !!expected;
    }
    const when = expected || scheduled;
    return {
      service: String(ev.publicservicename || ''),
      operator: ev.operator || null,
      destination: ev.destination || '',
      scheduled: scheduled?.toISOString() ?? null,
      expected: when?.toISOString() ?? null,
      live,
      minutes: when ? Math.round((when - now) / 60000) : null,
      delayMin: live && scheduled && expected ? Math.round((expected - scheduled) / 60000) : 0,
      status: ev.status || null,
      cancelled: ev.status === 'cancelled',
      journeyId: ev.journey?.id || null,
      mode: isTram(ev.operator, ev.publicservicename) ? 'tram' : 'bus',
    };
  });
  events.sort((a, b) => (a.minutes ?? 1e9) - (b.minutes ?? 1e9));
  return {
    code: stop?.atcocode,
    name: stop?.name,
    notices: (stop?.notices || []).map((n) => n.notice).filter(Boolean),
    departures: events.filter((e) => e.minutes === null || e.minutes > -2),
    fetchedAt: now.toISOString(),
  };
}

const eventsQuery = '&eventType=departure&ordering=RealDep&timeFormat=Local&doCountdown=true&lookahead=90&maxEvents=12';

export const getDepartures = cached(20_000, async (code) => {
  const doc = await api(`/stops/StopEvents?atcoCode=${encodeURIComponent(code)}${eventsQuery}`, 'tracker:departures');
  const stop = Array.isArray(doc) ? doc[0] : doc;
  return normaliseStopEvents(stop);
});

// ---------------------------------------------------------------- timetables (for ghost buses)

export const getTimetable = cached(6 * 3600e3, async (key) => {
  const [service, operator] = key.split('|');
  const date = todayLocal();
  const doc = await api(
    `/timetables/GetServiceTimetable?publicservicename=${encodeURIComponent(service)}&operator=${encodeURIComponent(operator || 'LOTH')}&date=${date}`,
    'tracker:timetables',
  );
  return (doc?.directions || []).flatMap((d) =>
    (d.trips || []).map((t) => ({
      direction: d.direction,
      block: t.operation?.block || null,
      start: t.starttime,
      end: t.endtime,
      events: (t.events || []).map((e) => ({ code: e.atcocode, time: e.departure || e.arrival })),
    })),
  );
});

export const _test = { normaliseStopEvents, resetBackoff: () => (backoffUntil = 0), forget: () => lastPos.clear() };
