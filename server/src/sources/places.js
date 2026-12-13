// Places worth a word while you ride along: every Wikipedia article with
// coordinates in and around Edinburgh, indexed once (refreshed monthly) and
// kept in the data volume. Short summaries are fetched as they're needed and
// cached. Text from Wikipedia, CC BY-SA 4.0; each card links to its article.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config.js';
import { warnOnce } from '../http.js';
import { record } from '../diag.js';

const API = 'https://en.wikipedia.org/w/api.php';
const MONTH = 30 * 86400e3;
// geosearch reaches 10 km at most, so cover the city with a few overlapping circles
const GRID = [
  [55.975, -3.31], [55.975, -3.19], [55.975, -3.07],
  [55.925, -3.31], [55.925, -3.19], [55.925, -3.07],
  [55.885, -3.25], [55.885, -3.13],
];
// articles that are rarely interesting from a bus window
const DULL = /^(List of|Category:)|\b(constituency|ward|electoral|postcode|railway line|bus route|school district)\b/i;

let index = null; // [{ id, title, lat, lon }]
let building = null;
const summaries = new Map();
const file = () => join(config.dataDir, 'places.json');

const q = (params) => `${API}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`;
async function wiki(params) {
  const res = await fetch(q(params), { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  return res.json();
}

export async function buildIndex() {
  const seen = new Map();
  for (const [lat, lon] of GRID) {
    const d = await wiki({ action: 'query', list: 'geosearch', gscoord: `${lat}|${lon}`, gsradius: '10000', gslimit: '500' });
    for (const p of d?.query?.geosearch || []) {
      if (!seen.has(p.pageid) && !DULL.test(p.title)) seen.set(p.pageid, { id: p.pageid, title: p.title, lat: p.lat, lon: p.lon });
    }
  }
  return [...seen.values()];
}

function load() {
  if (index) return index;
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8'));
    index = raw.places;
    if (Date.now() - raw.at > MONTH) refresh();
  } catch {
    refresh();
  }
  return index || [];
}

function refresh() {
  if (building) return building;
  building = buildIndex()
    .then((places) => {
      if (places.length) {
        index = places;
        mkdirSync(config.dataDir, { recursive: true });
        writeFileSync(file(), JSON.stringify({ at: Date.now(), places }));
        record('places (Wikipedia)', true, { detail: { places: places.length } });
      }
    })
    .catch((e) => {
      record('places (Wikipedia)', false, { error: e.message });
      warnOnce('places', `Couldn't index nearby places: ${e.message}`);
    })
    .finally(() => (building = null));
  return building;
}

export function startPlaces() {
  if (!config.placesEnabled) return;
  if (!existsSync(file())) refresh();
  else load();
}

const metres = (a, b) => {
  const k = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * k);
};

// Trim to a couple of sentences that fit on a card.
export function shorten(text, max = 300) {
  const clean = String(text || '').replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+(\s|$)/g) || [clean];
  let out = '';
  for (const s of sentences) {
    if ((out + s).length > max) break;
    out += s;
  }
  return (out || clean.slice(0, max - 1) + '…').trim();
}

async function summary(p) {
  if (summaries.has(p.id)) return summaries.get(p.id);
  const d = await wiki({ action: 'query', prop: 'extracts|pageimages|description|pageprops', exintro: '1', explaintext: '1', exsentences: '4', piprop: 'thumbnail', pithumbsize: '360', pageids: String(p.id) });
  const page = d?.query?.pages?.[0];
  const s = page && !page.missing && page.pageprops?.disambiguation === undefined
    ? { text: shorten(page.extract), description: page.description || '', thumb: page.thumbnail?.source || null }
    : null;
  if (summaries.size > 3000) summaries.clear();
  summaries.set(p.id, s && s.text.length > 50 ? s : null);
  return summaries.get(p.id);
}

// The nearest place you haven't been told about yet.
export async function nearby({ lat, lon, exclude = [], radius = 350 }) {
  const places = load();
  if (!places.length) return null;
  const skip = new Set(exclude.map(Number));
  const here = { lat, lon };
  const near = places
    .filter((p) => !skip.has(p.id) && Math.abs(p.lat - lat) < 0.006 && Math.abs(p.lon - lon) < 0.01)
    .map((p) => ({ ...p, d: metres(p, here) }))
    .filter((p) => p.d <= radius)
    .sort((a, b) => a.d - b.d)
    .slice(0, 5);
  for (const p of near) {
    try {
      const s = await summary(p);
      if (s) return { id: p.id, title: p.title, ...s, distanceM: Math.round(p.d), lat: p.lat, lon: p.lon, url: `https://en.wikipedia.org/?curid=${p.id}` };
    } catch (e) {
      record('places (Wikipedia)', false, { error: e.message });
      return null;
    }
  }
  return null;
}

export const _test = { setIndex: (p) => (index = p), clear: () => summaries.clear() };
