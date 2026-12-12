import { api } from './api.js';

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
});

export async function loadSettings() {
  const s = await api.get('/settings');
  Object.assign(settings, s, { loaded: true });
  applyTheme();
}

export async function saveSettings(patch) {
  const s = await api.put('/settings', patch);
  Object.assign(settings, s);
  applyTheme();
}

export function applyTheme() {
  const t = settings.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : settings.theme;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#14161a' : '#f6f3ee');
}

export const isDark = () => document.documentElement.dataset.theme === 'dark';

// OpenFreeMap styles. Liberty is the full-colour default (parks, water, 3D
// buildings when tilted); Bright is bolder; Positron is the calm grey one.
export const MAP_STYLES = { liberty: 'Colour', bright: 'Bright', positron: 'Muted' };
export function mapStyleUrl() {
  const key = isDark() ? 'dark' : MAP_STYLES[settings.mapStyle] ? settings.mapStyle : 'liberty';
  return `https://tiles.openfreemap.org/styles/${key}`;
}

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
