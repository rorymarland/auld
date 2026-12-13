import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';

mkdirSync(config.dataDir, { recursive: true });

export const db = new DatabaseSync(join(config.dataDir, 'auld.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS feedback (
    event_key TEXT PRIMARY KEY, vote INTEGER NOT NULL, title TEXT, tokens TEXT NOT NULL, at INTEGER NOT NULL
  );
  DROP TABLE IF EXISTS trips; -- Leave Now nudges were retired with the Plan page
  CREATE TABLE IF NOT EXISTS notified (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS positions (
    t INTEGER NOT NULL, id TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, svc TEXT, mode TEXT
  );
  CREATE INDEX IF NOT EXISTS positions_t ON positions (t);
  CREATE TABLE IF NOT EXISTS pulse (t INTEGER PRIMARY KEY, count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS embeddings (key TEXT PRIMARY KEY, vec TEXT NOT NULL);
`);

// ---------------------------------------------------------------- settings

export const DEFAULT_SETTINGS = {
  name: '',
  home: null, // { lat, lon } – stays in your data volume, never in the repo
  homeLabel: '',
  interests: [],
  walkSpeedKmh: 4.8,
  bufferMin: 2,
  theme: 'light', // light by default; dark and auto are available
  mapStyle: 'auto', // auto (Auld tiles when built, else liberty) | auld | liberty | bright | positron
  favouriteStops: [], // [{ code, name, lat, lon }]
  favouriteServices: [], // ['23', '27']
  layers: { trails: true, stops: true, heritage: true, ghosts: true, air: true },
  digest: { enabled: false, dow: 7, time: '18:00' },
  kidsFriendly: false,
  // Live map choices, remembered between visits
  live: { trails: true, stops: true, heritage: true, ghosts: true, events: true, rings: true, bunching: true, radar: false, colourMode: 'service' },
  skyLight: 'sun', // sun (golden hour, twilight, night) | notwilight | off
  music: { style: 'drift', volume: 0.6 },
};

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) {
    try {
      s[r.key] = JSON.parse(r.value);
    } catch {
      /* ignore a corrupt row */
    }
  }
  s.layers = { ...DEFAULT_SETTINGS.layers, ...(s.layers || {}) };
  s.digest = { ...DEFAULT_SETTINGS.digest, ...(s.digest || {}) };
  s.live = { ...DEFAULT_SETTINGS.live, ...(s.live || {}) };
  s.music = { ...DEFAULT_SETTINGS.music, ...(s.music || {}) };
  return s;
}

const ALLOWED = new Set(Object.keys(DEFAULT_SETTINGS));

export function saveSettings(patch) {
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch || {})) {
    if (!ALLOWED.has(k)) continue;
    put.run(k, JSON.stringify(sanitise(k, v)));
  }
  return getSettings();
}

function sanitise(key, v) {
  switch (key) {
    case 'name':
    case 'homeLabel':
      return String(v ?? '').slice(0, 60);
    case 'home':
      if (!v || !Number.isFinite(+v.lat) || !Number.isFinite(+v.lon)) return null;
      return { lat: +(+v.lat).toFixed(5), lon: +(+v.lon).toFixed(5) };
    case 'interests':
      return (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 40);
    case 'walkSpeedKmh':
      return Math.min(8, Math.max(2, +v || 4.8));
    case 'bufferMin':
      return Math.min(15, Math.max(0, Math.round(+v || 0)));
    case 'theme':
      return ['light', 'dark', 'auto'].includes(v) ? v : 'light';
    case 'mapStyle':
      return ['auto', 'auld', 'liberty', 'bright', 'positron'].includes(v) ? v : 'auto';
    case 'favouriteServices':
      return (Array.isArray(v) ? v : []).map((x) => String(x).trim().toUpperCase().slice(0, 8)).filter(Boolean).slice(0, 30);
    case 'favouriteStops':
      return (Array.isArray(v) ? v : [])
        .filter((x) => x && x.code)
        .slice(0, 30)
        .map((x) => ({ code: String(x.code), name: String(x.name || x.code).slice(0, 80), lat: +x.lat || null, lon: +x.lon || null }));
    case 'live': {
      const out = {};
      for (const [k, d] of Object.entries(DEFAULT_SETTINGS.live)) {
        const x = v?.[k];
        out[k] = typeof d === 'boolean' ? (typeof x === 'boolean' ? x : d) : ['service', 'speed', 'delay'].includes(x) ? x : d;
      }
      return out;
    }
    case 'skyLight':
      return ['sun', 'notwilight', 'off'].includes(v) ? v : 'sun';
    case 'music':
      return {
        style: ['drift', 'tape', 'clockwork', 'musicbox', 'glass', 'nightbus'].includes(v?.style) ? v.style : 'drift',
        volume: Math.min(1, Math.max(0, Number.isFinite(+v?.volume) ? +v.volume : 0.6)),
      };
    default:
      return v;
  }
}

// ---------------------------------------------------------------- notifications de-dupe

export function alreadyNotified(key) {
  return !!db.prepare('SELECT 1 FROM notified WHERE key = ?').get(key);
}

export function markNotified(key) {
  db.prepare('INSERT OR REPLACE INTO notified (key, at) VALUES (?, ?)').run(key, Date.now());
  db.prepare('DELETE FROM notified WHERE at < ?').run(Date.now() - 3 * 86400e3);
}
