// Bus and tram route shapes from OpenStreetMap, so vehicles can glide along
// the real roads instead of cutting corners. Fetched from the Overpass API on
// first start (and weekly after that), stitched into continuous lines,
// simplified and cached in the data volume. Map data © OpenStreetMap
// contributors, ODbL.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';
import { warnOnce } from '../http.js';
import { record, note } from '../diag.js';

const FILE = () => join(config.dataDir, 'routes.json');
const WEEK = 7 * 86400e3;
const BBOX = '55.80,-3.60,56.03,-2.80'; // Edinburgh and the Lothians (s,w,n,e)

export const OVERPASS_QUERY = `[out:json][timeout:180];
(
  relation["type"="route"]["route"="bus"]["operator"~"Lothian",i](${BBOX});
  relation["type"="route"]["route"="bus"]["network"~"Lothian",i](${BBOX});
  relation["type"="route"]["route"="tram"](${BBOX});
);
out geom;`;

let state = { fetchedAt: 0, routes: [], loading: false };

// ---------------------------------------------------------------- geometry helpers

const K_LAT = 111_320;
const K_LON = 111_320 * Math.cos((55.95 * Math.PI) / 180);
const dist = (a, b) => Math.hypot((a[0] - b[0]) * K_LON, (a[1] - b[1]) * K_LAT);

// Join a relation's ways (in member order) into as few continuous lines as
// possible. Ways can point either way; small gaps (roundabouts, missing
// links) up to 60 m are bridged with a straight join.
export function stitch(ways, bridgeM = 60) {
  const lines = [];
  let cur = null;
  let fresh = false; // cur is still a single way, so it may need flipping
  for (const raw of ways) {
    if (!raw || raw.length < 2) continue;
    const seg = raw;
    const closed = dist(seg[0], seg.at(-1)) < 1;
    if (!cur) {
      if (closed) continue; // a lone roundabout tells us nothing about direction
      cur = seg.slice();
      fresh = true;
      continue;
    }
    if (closed) continue; // roundabouts: the next way's join bridges them
    const end = cur.at(-1);
    const start = cur[0];
    const options = [
      { d: dist(end, seg[0]), apply: () => cur.push(...seg.slice(dist(end, seg[0]) < 1 ? 1 : 0)) },
      { d: dist(end, seg.at(-1)), apply: () => { const r = seg.slice().reverse(); cur.push(...r.slice(dist(end, r[0]) < 1 ? 1 : 0)); } },
    ];
    if (fresh) {
      options.push(
        { d: dist(start, seg[0]), apply: () => { cur.reverse(); cur.push(...seg.slice(dist(cur.at(-1), seg[0]) < 1 ? 1 : 0)); } },
        { d: dist(start, seg.at(-1)), apply: () => { cur.reverse(); const r = seg.slice().reverse(); cur.push(...r.slice(dist(cur.at(-1), r[0]) < 1 ? 1 : 0)); } },
      );
    }
    const best = options.reduce((m, o) => (o.d < m.d ? o : m));
    if (best.d <= bridgeM) {
      best.apply();
      fresh = false;
    } else {
      lines.push(cur);
      cur = seg.slice();
      fresh = true;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Douglas-Peucker in metres.
export function simplify(points, tol = 4) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = points[a][0] * K_LON, ay = points[a][1] * K_LAT;
    const bx = points[b][0] * K_LON, by = points[b][1] * K_LAT;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    let worst = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] * K_LON, py = points[i][1] * K_LAT;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > worst) [worst, idx] = [d, i];
    }
    if (worst > tol) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export const lineLength = (l) => l.reduce((s, p, i) => (i ? s + dist(l[i - 1], p) : 0), 0);

// ---------------------------------------------------------------- Overpass → routes

export function parseOverpass(doc) {
  const routes = [];
  for (const el of doc.elements || []) {
    if (el.type !== 'relation' || !el.tags) continue;
    const mode = el.tags.route === 'tram' ? 'tram' : 'bus';
    const service = String(el.tags.ref || (mode === 'tram' ? 'TRAM' : '')).trim().toUpperCase();
    if (!service) continue;
    const ways = (el.members || [])
      .filter((m) => m.type === 'way' && m.geometry && !/platform|stop/.test(m.role || ''))
      .map((m) => m.geometry.map((g) => [+g.lon.toFixed(6), +g.lat.toFixed(6)]));
    const lines = stitch(ways)
      .map((l) => simplify(l, 3.5))
      .filter((l) => lineLength(l) > 250);
    if (!lines.length) continue;
    routes.push({
      id: el.id,
      service,
      mode,
      name: el.tags.name || null,
      from: el.tags.from || null,
      to: el.tags.to || null,
      lines,
    });
  }
  return routes;
}

async function overpass() {
  const endpoints = config.overpassUrl
    ? [config.overpassUrl]
    : ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  let lastErr;
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': config.userAgent, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
        signal: AbortSignal.timeout(240_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function refreshRoutes({ force = false } = {}) {
  if (!config.routesEnabled || state.loading) return state;
  if (!force && Date.now() - state.fetchedAt < WEEK && state.routes.length) return state;
  state.loading = true;
  try {
    const doc = await overpass();
    const routes = parseOverpass(doc);
    if (!routes.length) throw new Error('No Lothian or tram routes in the Overpass response');
    state = { fetchedAt: Date.now(), routes, loading: false };
    writeFileSync(FILE(), JSON.stringify({ fetchedAt: state.fetchedAt, routes }));
    record('routes (OpenStreetMap)', true, { detail: summary() });
  } catch (e) {
    state.loading = false;
    record('routes (OpenStreetMap)', false, { error: e.message });
    warnOnce('routes', `Route shapes unavailable (${e.message}); vehicles will glide in straight lines.`);
  }
  return state;
}

function summary() {
  const services = new Set(state.routes.map((r) => r.service));
  return { services: services.size, relations: state.routes.length, updated: new Date(state.fetchedAt).toISOString().slice(0, 10) };
}

export function loadRoutes() {
  try {
    if (existsSync(FILE())) {
      const d = JSON.parse(readFileSync(FILE(), 'utf8'));
      state = { fetchedAt: d.fetchedAt || 0, routes: d.routes || [], loading: false };
      note('routes (OpenStreetMap)', summary());
    }
  } catch {
    /* a bad cache is refetched */
  }
}

export function startRoutes() {
  loadRoutes();
  refreshRoutes();
  setInterval(() => refreshRoutes(), 6 * 3600e3);
}

export const routesState = () => state;

// Compact payload for the browser: service -> list of lines.
export function routesPayload() {
  const services = {};
  for (const r of state.routes) {
    const key = r.mode === 'tram' ? 'TRAM' : r.service;
    (services[key] ||= []).push(...r.lines);
  }
  return { fetchedAt: state.fetchedAt, services, attribution: '© OpenStreetMap contributors' };
}

export const _test = { setRoutes: (routes) => (state = { fetchedAt: Date.now(), routes, loading: false }) };
