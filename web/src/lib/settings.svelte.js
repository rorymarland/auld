import { api } from './api.js';
import { auldStyle } from './map/style.js';

export const settings = $state({
  loaded: false,
  name: '',
  home: null,
  homeLabel: '',
  interests: [],
  walkSpeedKmh: 4.8,
  bufferMin: 2,
  theme: 'light',
  mapStyle: 'liberty',
  favouriteStops: [],
  favouriteServices: [],
  layers: { trails: true, stops: true, heritage: true, ghosts: true, air: true },
  digest: { enabled: false, dow: 7, time: '18:00' },
  kidsFriendly: false,
  live: { trails: true, stops: true, heritage: true, ghosts: true, events: true, rings: true, bunching: true, radar: false, colourMode: 'service' },
  skyLight: 'sun',
  music: { style: 'drift', volume: 0.6 },
});

// Whether Auld's own Edinburgh tiles have been built on the server yet.
export const tiles = $state({ ready: false, building: false });

export async function loadSettings() {
  const [s, t] = await Promise.all([api.get('/settings'), api.get('/tiles').catch(() => null)]);
  if (t) Object.assign(tiles, t);
  Object.assign(settings, s, { loaded: true });
  applyTheme();
}

export async function saveSettings(patch) {
  const s = await api.put('/settings', patch);
  Object.assign(settings, s);
  applyTheme();
}

// Small, frequent changes (a layer chip, the volume slider): update at once,
// save to the server shortly after so a flurry of taps is one request.
const pending = {};
let saveTimer;
export function saveSoon(key, patch) {
  settings[key] = { ...settings[key], ...patch };
  pending[key] = settings[key];
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const body = { ...pending };
    for (const k of Object.keys(pending)) delete pending[k];
    api.put('/settings', body).catch(() => {});
  }, 600);
}

export function applyTheme() {
  const t = settings.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#14161a' : '#f6f3ee');
}

export const isDark = () => document.documentElement.dataset.theme === 'dark';

// "Auld" is the app's own style on self-hosted Edinburgh tiles (no outside
// map service). "Auto" uses it once the server has built the tiles and falls
// back to OpenFreeMap Liberty until then. The others are OpenFreeMap styles:
// Liberty is full colour, Bright is bolder, Positron is the calm grey one.
export const MAP_STYLES = { auto: 'Auto', auld: 'Auld', liberty: 'Colour', bright: 'Bright', positron: 'Muted' };

// Returns either a style URL or a style object (the self-hosted Auld style).
export function mapStyleUrl() {
  const pick = MAP_STYLES[settings.mapStyle] ? settings.mapStyle : 'auto';
  if ((pick === 'auld' || pick === 'auto') && tiles.ready) return auldStyle(isDark() ? 'dark' : 'light');
  const key = isDark() ? 'dark' : pick === 'auld' || pick === 'auto' ? 'liberty' : pick;
  return `https://tiles.openfreemap.org/styles/${key}`;
}
export const styleKey = (s) => (typeof s === 'string' ? s : s?.name);

export function isFavouriteStop(code) {
  return settings.favouriteStops.some((s) => s.code === code);
}

export async function toggleFavouriteStop(stop) {
  const list = isFavouriteStop(stop.code)
    ? settings.favouriteStops.filter((s) => s.code !== stop.code)
    : [...settings.favouriteStops, { code: stop.code, name: stop.name, lat: stop.lat, lon: stop.lon }];
  await saveSettings({ favouriteStops: list });
}

export async function toggleFavouriteService(service) {
  const s = String(service).toUpperCase();
  const list = settings.favouriteServices.includes(s) ? settings.favouriteServices.filter((x) => x !== s) : [...settings.favouriteServices, s];
  await saveSettings({ favouriteServices: list });
}
