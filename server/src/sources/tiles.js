// Self-hosted map tiles. On first start, Auld cuts Edinburgh and the Lothians
// out of the newest Protomaps daily build with the pmtiles CLI (bundled in
// the Docker image) and serves the single file from the data volume, with
// HTTP range requests. ~20-40 MB, refreshed every couple of months.
// Map data © OpenStreetMap contributors (ODbL), Protomaps.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { warnOnce } from '../http.js';
import { record, note } from '../diag.js';

const DIR = () => join(config.dataDir, 'tiles');
export const TILE_FILE = () => join(DIR(), 'edinburgh.pmtiles');
const MAX_AGE = 60 * 86400e3;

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
    await run(config.tiles.pmtilesBin, ['extract', source, part, `--bbox=${config.tiles.bbox}`, `--maxzoom=${config.tiles.maxzoom}`, '--download-threads=4']);
    renameSync(part, TILE_FILE());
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
  if (state.ready) note('map tiles (self-hosted)', { status: 'ready', size: `${(state.size / 1e6).toFixed(1)} MB` });
  if (!state.ready || Date.now() - state.updated > MAX_AGE) buildTiles();
  setInterval(() => {
    refreshState();
    if (state.ready && Date.now() - state.updated > MAX_AGE) buildTiles();
  }, 24 * 3600e3);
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
