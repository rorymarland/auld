// City layers: weather (Open-Meteo), air quality (Open-Meteo model, plus
// optional WAQI stations), rivers and rain (SEPA), heritage (HES).

import { config } from '../config.js';
import { fetchJson, cached, warnOnce } from '../http.js';
import { tracked } from '../diag.js';

// ---------------------------------------------------------------- weather

export const getWeather = cached(10 * 60e3, tracked('weather (Open-Meteo)', async (key) => {
  const [lat, lon] = key.split(',');
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,is_day,cloud_cover',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,visibility,weather_code',
    daily: 'sunrise,sunset,temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: config.timezone,
    forecast_days: '3',
  });
  const d = await fetchJson(u.toString());
  const nowIso = d.current?.time;
  const idx = Math.max(0, (d.hourly?.time || []).findIndex((t) => t >= nowIso));
  const next = (k, n) => (d.hourly?.[k] || []).slice(idx, idx + n);
  const rainNextHour = next('precipitation', 2).reduce((a, b) => a + (b || 0), 0);
  const firstRain = (d.hourly?.time || []).slice(idx, idx + 6).find((_, i) => (next('precipitation', 6)[i] || 0) >= 0.2);
  return {
    current: d.current,
    hourly: {
      time: (d.hourly?.time || []).slice(idx, idx + 24),
      temperature: next('temperature_2m', 24),
      feelsLike: next('apparent_temperature', 24),
      precipitation: next('precipitation', 24),
      precipProb: next('precipitation_probability', 24),
    },
    daily: d.daily,
    flags: {
      haar: (d.current?.visibility ?? 99999) < 1500, // sea fog off the Forth
      frost: (d.current?.temperature_2m ?? 9) <= 0.5,
      rainSoon: rainNextHour >= 0.3,
      firstRain: firstRain || null,
    },
  };
}));

// ---------------------------------------------------------------- air quality

// UK Daily Air Quality Index bands (µg/m³). Applied to modelled current values,
// so treat the result as an indication rather than an official DAQI.
const DAQI = {
  pm2_5: [11, 23, 35, 41, 47, 53, 58, 64, 70],
  pm10: [16, 33, 50, 58, 66, 75, 83, 91, 100],
  nitrogen_dioxide: [67, 134, 200, 267, 334, 400, 467, 534, 600],
  ozone: [33, 66, 100, 120, 140, 160, 187, 213, 240],
};

export function daqiIndex(pollutant, value) {
  const bands = DAQI[pollutant];
  if (!bands || value == null) return null;
  const i = bands.findIndex((b) => value <= b);
  return i === -1 ? 10 : i + 1;
}

export const daqiBand = (i) => (i == null ? null : i <= 3 ? 'Low' : i <= 6 ? 'Moderate' : i <= 9 ? 'High' : 'Very high');

export const getAir = cached(20 * 60e3, tracked('air quality', async (key) => {
  const [lat, lon] = key.split(',');
  const u = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  u.search = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: 'pm2_5,pm10,nitrogen_dioxide,ozone',
    hourly: 'pm2_5,nitrogen_dioxide',
    timezone: config.timezone,
    forecast_days: '1',
  });
  const d = await fetchJson(u.toString());
  const c = d.current || {};
  const parts = Object.keys(DAQI).map((k) => ({ pollutant: k, value: c[k] ?? null, index: daqiIndex(k, c[k]) }));
  const worst = parts.reduce((m, p) => (p.index > (m?.index ?? 0) ? p : m), null);
  let stations = [];
  if (config.waqiToken) {
    try {
      const s = await fetchJson(`https://api.waqi.info/map/bounds?latlng=55.85,-3.42,56.0,-3.02&networks=all&token=${config.waqiToken}`);
      if (s.status === 'ok') stations = s.data.map((x) => ({ name: x.station?.name, lat: x.lat, lon: x.lon, aqi: Number(x.aqi) || null, time: x.station?.time }));
    } catch (e) {
      warnOnce('waqi', `WAQI failed: ${e.message}`);
    }
  }
  return { modelled: true, index: worst?.index ?? null, band: daqiBand(worst?.index), main: worst?.pollutant ?? null, parts, stations };
}));

// ---------------------------------------------------------------- rivers and rain (SEPA)

const SEPA = 'https://timeseries.sepa.org.uk/KiWIS/KiWIS?service=kisters&type=queryServices&datasource=0&format=json';

export const GAUGES = [
  { station: '14880', name: 'Water of Leith at Colinton', river: 'Water of Leith', lat: 55.9058, lon: -3.2621 },
  { station: '14868', name: 'Water of Leith at Murrayfield', river: 'Water of Leith', lat: 55.9456, lon: -3.2378 },
  { station: '14876', name: 'Braid Burn at Liberton', river: 'Braid Burn', lat: 55.9246, lon: -3.1658 },
];
export const RAIN_GAUGES = [
  { station: '15201', name: 'Royal Botanic Garden', lat: 55.9666, lon: -3.2123 },
  { station: '525510', name: 'Comiston', lat: 55.9102, lon: -3.216 },
];

async function series(path, period) {
  const d = await fetchJson(`${SEPA}&request=getTimeseriesValues&ts_path=${path}&period=${period}&returnfields=Timestamp,Value`, { timeoutMs: 25000 });
  return (d?.[0]?.data || []).filter((r) => r[1] !== null).map(([t, v]) => [t, +v]);
}

export const getRivers = cached(15 * 60e3, tracked('rivers and rain (SEPA)', async () => {
  const month = new Date().getUTCMonth();
  const gauges = await Promise.all(
    GAUGES.map(async (g) => {
      try {
        const [level, ltvMean, ltvMax] = await Promise.all([
          series(`1/${g.station}/SG/15m.Cmd`, 'P1D'),
          series(`1/${g.station}/SG/LTV.HMonth.Mean`, 'P5Y').catch(() => []),
          series(`1/${g.station}/SG/LTV.HMonth.Max`, 'P5Y').catch(() => []),
        ]);
        const pick = (s) => s.find(([t]) => new Date(t).getUTCMonth() === month)?.[1] ?? null;
        const latest = level.at(-1)?.[1] ?? null;
        const hourAgo = level.at(-5)?.[1] ?? null;
        return {
          ...g,
          level: latest,
          trend: latest != null && hourAgo != null ? +(latest - hourAgo).toFixed(3) : null,
          updated: level.at(-1)?.[0] ?? null,
          series: level,
          monthMean: pick(ltvMean),
          monthMax: pick(ltvMax),
        };
      } catch (e) {
        warnOnce(`sepa-${g.station}`, `SEPA ${g.name} failed: ${e.message}`);
        return { ...g, level: null, series: [] };
      }
    }),
  );
  const rain = await Promise.all(
    RAIN_GAUGES.map(async (g) => {
      try {
        const s = await series(`1/${g.station}/RE/15m.Total`, 'P1D');
        const sum = (n) => +s.slice(-n).reduce((a, [, v]) => a + v, 0).toFixed(1);
        return { ...g, lastHour: sum(4), last24h: sum(96), series: s };
      } catch (e) {
        warnOnce(`sepa-${g.station}`, `SEPA rain ${g.name} failed: ${e.message}`);
        return { ...g, lastHour: null, last24h: null, series: [] };
      }
    }),
  );
  return { gauges, rain, updated: Date.now() };
}));

// ---------------------------------------------------------------- rain radar (RainViewer)

// Free for personal use, credited in the UI. Past two hours in 10-minute
// frames; tiles stop at zoom 7, so the map stretches them (soft, which suits rain).
export const getRadar = cached(5 * 60e3, tracked('rain radar (RainViewer)', async () => {
  const d = await fetchJson('https://api.rainviewer.com/public/weather-maps.json');
  return {
    host: d.host,
    frames: (d.radar?.past || []).map((f) => ({ time: f.time * 1000, path: f.path })),
    maxZoom: 7,
  };
}));

// ---------------------------------------------------------------- heritage (Historic Environment Scotland)

const HES = 'https://inspire.hes.scot/arcgis/rest/services/HES/Listed_Buildings/MapServer/0/query';

export const getHeritage = cached(6 * 3600e3, tracked('heritage (HES)', async (bboxKey) => {
  const [w, s, e, n] = bboxKey.split(',').map(Number);
  const u = new URL(HES);
  u.search = new URLSearchParams({
    where: "CATEGORY='A'",
    geometry: `${w},${s},${e},${n}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'ENT_TITLE,DES_TITLE,DES_REF,DESIGNATED,LINK,CATEGORY',
    f: 'geojson',
  });
  const d = await fetchJson(u.toString(), { timeoutMs: 25000 });
  return (d.features || []).slice(0, 400).map((f) => ({
    ref: f.properties.DES_REF,
    name: (f.properties.ENT_TITLE || '').replace(/, Edinburgh$/, ''),
    title: f.properties.DES_TITLE,
    designated: f.properties.DESIGNATED ? new Date(f.properties.DESIGNATED).getUTCFullYear() : null,
    link: f.properties.LINK,
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  }));
}));

// Snap a viewport to a ~1 km grid so nearby pans share a cache entry.
export function heritageKey(bbox) {
  const [w, s, e, n] = bbox.split(',').map(Number);
  if ([w, s, e, n].some((x) => !Number.isFinite(x))) return null;
  if (e - w > 0.06 || n - s > 0.04) return null; // only when zoomed in
  const g = 0.01;
  const snap = (x, f) => (Math[f](x / g) * g).toFixed(2);
  return `${snap(w, 'floor')},${snap(s, 'floor')},${snap(e, 'ceil')},${snap(n, 'ceil')}`;
}
