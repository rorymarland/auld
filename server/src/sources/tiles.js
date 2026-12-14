// Self-hosted map tiles. On first start, Auld cuts Edinburgh and the Lothians
// out of the newest Protomaps daily build with the pmtiles CLI (bundled in
// the Docker image) and serves the single file from the data volume, with
// HTTP range requests. ~20-40 MB, refreshed every couple of months.
// Map data © OpenStreetMap contributors (ODbL), Protomaps.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync, createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { warnOnce } from '../http.js';
import { record, note } from '../diag.js';
import { routesState } from './routes.js';

const DIR = () => join(config.dataDir, 'tiles');
export const TILE_FILE = () => join(DIR(), 'edinburgh.pmtiles');
const MAX_AGE = 60 * 86400e3;

const META = () => `${TILE_FILE()}.json`;
// never further than this, whatever the routes say
const LIMIT = [-4.2, 55.55, -2.1, 56.35];

// The area to cut: the configured box, widened to take in every bus and tram
// route Auld knows about (Lothian Country runs out to Bathgate and Dunbar),
// so riding a bus never takes you off the edge of the map.
export function wantedBbox() {
  let [w, s, e, n] = config.tiles.bbox.split(',').map(Number);
  for (const r of routesState().routes || []) {
    for (const line of r.lines || []) {
      for (const [x, y] of line) {
        if (x < w) w = x;
        if (x > e) e = x;
        if (y < s) s = y;
        if (y > n) n = y;
      }
    }
  }
  const pad = 0.03;
  const b = [Math.max(LIMIT[0], w - pad), Math.max(LIMIT[1], s - pad), Math.min(LIMIT[2], e + pad), Math.min(LIMIT[3], n + pad)];
  return b.map((v, i) => (i < 2 ? Math.floor(v * 100) : Math.ceil(v * 100)) / 100);
}
const covers = (outer, inner) => outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];
function readMeta() {
  try {
    return JSON.parse(readFileSync(META(), 'utf8'));
  } catch {
    return null;
  }
}
// does the built map still match what's wanted?
function stale() {
  if (!state.ready) return true;
  if (Date.now() - state.updated > MAX_AGE) return true;
  const meta = readMeta();
  return !meta || meta.maxzoom !== config.tiles.maxzoom || !covers(meta.bbox, wantedBbox());
}

const state = { ready: false, size: 0, updated: null, building: false, progress: null, error: null, source: null };

export const tilesState = () => ({ ...state });

function refreshState() {
  try {
    const st = statSync(TILE_FILE());
    Object.assign(state, { ready: st.size > 1024, size: st.size, updated: st.mtimeMs });
  } catch {
    Object.assign(state, { ready: false, size: 0, updated: null });
  }
}

// Daily builds are named by date; find the newest one still published.
export async function latestBuild(now = new Date()) {
  for (let back = 0; back < 10; back++) {
    const d = new Date(now.getTime() - back * 86400e3);
    const ymd = d.toISOString().slice(0, 10).replaceAll('-', '');
    const url = `https://build.protomaps.com/${ymd}.pmtiles`;
    try {
      const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': config.userAgent } });
      if (res.ok) return url;
    } catch {
      /* try the day before */
    }
  }
  throw new Error('No recent Protomaps build found');
}

function run(bin, args) {
  return new Promise((resolve, reject) => {
    let tail = '';
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (b) => {
      tail = (tail + b.toString()).slice(-400);
      const line = tail.trim().split(/\r|\n/).pop();
      if (line) state.progress = line.slice(0, 160);
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`pmtiles CLI not found (${bin})`) : e));
    p.on('close', (code) => (code === 0 ? resolve(tail) : reject(new Error(`pmtiles exited with ${code}: ${tail.trim().split('\n').pop()}`))));
  });
}

export async function buildTiles() {
  if (state.building) return state;
  state.building = true;
  state.error = null;
  mkdirSync(DIR(), { recursive: true });
  const part = `${TILE_FILE()}.part`;
  try {
    const source = config.tiles.source || (await latestBuild());
    state.source = source;
    note('map tiles (self-hosted)', { status: 'building', from: source.replace(/^https?:\/\//, '') });
    if (existsSync(part)) unlinkSync(part);
    const bbox = wantedBbox();
    await run(config.tiles.pmtilesBin, ['extract', source, part, `--bbox=${bbox.join(',')}`, `--maxzoom=${config.tiles.maxzoom}`, '--download-threads=4']);
    renameSync(part, TILE_FILE());
    writeFileSync(META(), JSON.stringify({ bbox, maxzoom: config.tiles.maxzoom, source, builtAt: Date.now() }));
    refreshState();
    record('map tiles (self-hosted)', true, { detail: { status: 'ready', size: `${(state.size / 1e6).toFixed(1)} MB` } });
  } catch (e) {
    state.error = e.message;
    record('map tiles (self-hosted)', false, { error: e.message });
    warnOnce('tiles', `Self-hosted tiles unavailable (${e.message}); using OpenFreeMap.`);
  } finally {
    state.building = false;
    state.progress = null;
  }
  return state;
}

export function startTiles() {
  if (!config.tiles.enabled) return;
  refreshState();
  if (state.ready) note('map tiles (self-hosted)', { status: 'ready', size: `${(state.size / 1e6).toFixed(1)} MB`, area: (readMeta()?.bbox || []).join(', ') });
  // the current map keeps being served while a new one is built
  if (stale()) buildTiles();
  setInterval(() => {
    refreshState();
    if (stale()) buildTiles();
  }, 6 * 3600e3);
}

// Serve the archive with range support (MapLibre reads it piecemeal).
export function serveTiles(c) {
  refreshState();
  if (!state.ready) return c.json({ error: 'Tiles not ready' }, 404);
  const size = state.size;
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    ETag: `"${size}-${Math.round(state.updated)}"`,
  };
  const range = c.req.header('range');
  if (c.req.method === 'HEAD') return new Response(null, { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
    let end = m[1] === '' || m[2] === '' ? size - 1 : Number(m[2]);
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const body = Readable.toWeb(createReadStream(TILE_FILE(), { start, end }));
    return new Response(body, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(createReadStream(TILE_FILE())), { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
}

// ---------------------------------------------------------------- terrain
// Elevation tiles (Terrarium PNGs from the open Terrain Tiles on AWS) for the
// 3D view. Fetched on first use and kept in the data volume, so the hills
// load from your own box after that. Only the Lothians are served, so this
// can't be used as a general proxy.

const TERRAIN_BOX = { w: -4.2, s: 55.55, e: -2.1, n: 56.35 };
const tileBounds = (z, x, y) => {
  const n = 2 ** z;
  const lon = (i) => (i / n) * 360 - 180;
  const lat = (j) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return { w: lon(x), e: lon(x + 1), n: lat(y), s: lat(y + 1) };
};
export function terrainAllowed(z, x, y) {
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 14 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return false;
  if (z < 8) return true;
  const b = tileBounds(z, x, y);
  return b.e > TERRAIN_BOX.w && b.w < TERRAIN_BOX.e && b.n > TERRAIN_BOX.s && b.s < TERRAIN_BOX.n;
}

const inflight = new Map();
export async function serveTerrain(c) {
  const z = Number(c.req.param('z'));
  const x = Number(c.req.param('x'));
  const y = Number(String(c.req.param('y')).replace(/\.png$/, ''));
  if (!terrainAllowed(z, x, y)) return c.json({ error: 'Outside the Lothians' }, 404);
  const file = join(config.dataDir, 'terrain', String(z), String(x), `${y}.png`);
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=2592000, immutable' };
  if (existsSync(file)) return new Response(readFileSync(file), { headers });
  const key = `${z}/${x}/${y}`;
  try {
    if (!inflight.has(key)) {
      inflight.set(key, (async () => {
        const url = config.terrainUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
        const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': config.userAgent } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        mkdirSync(join(config.dataDir, 'terrain', String(z), String(x)), { recursive: true });
        writeFileSync(file, buf);
        record('terrain tiles', true, { detail: { cached: 'on first use' } });
        return buf;
      })().finally(() => setTimeout(() => inflight.delete(key), 0)));
    }
    return new Response(await inflight.get(key), { headers });
  } catch (e) {
    record('terrain tiles', false, { error: e.message });
    return c.json({ error: 'Terrain unavailable' }, 502);
  }
}
