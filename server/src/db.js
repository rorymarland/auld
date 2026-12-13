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
  CREATE TABLE IF NOT EXISTS trips (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL);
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
    default:
      return v;
  }
}

// ---------------------------------------------------------------- trips

export function listTrips() {
  return db.prepare('SELECT id, data FROM trips ORDER BY id').all().map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
}

export function saveTrip(trip) {
  const { id, ...data } = trip;
  if (id) {
    db.prepare('UPDATE trips SET data = ? WHERE id = ?').run(JSON.stringify(data), id);
    return { id, ...data };
  }
  const r = db.prepare('INSERT INTO trips (data) VALUES (?)').run(JSON.stringify(data));
  return { id: Number(r.lastInsertRowid), ...data };
}

export function deleteTrip(id) {
  db.prepare('DELETE FROM trips WHERE id = ?').run(id);
}

// ---------------------------------------------------------------- notifications de-dupe

export function alreadyNotified(key) {
  return !!db.prepare('SELECT 1 FROM notified WHERE key = ?').get(key);
}

export function markNotified(key) {
  db.prepare('INSERT OR REPLACE INTO notified (key, at) VALUES (?, ?)').run(key, Date.now());
  db.prepare('DELETE FROM notified WHERE at < ?').run(Date.now() - 3 * 86400e3);
}
