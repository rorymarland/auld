// The live map. MapLibre draws the city; deck.gl draws everything that moves.
//
// The trick behind the smooth motion: the feed only reports positions every
// ~20 s. Each vehicle glides linearly from where it is drawn now to its newest
// reported position over one polling interval. Its trail is a TripsLayer path
// whose final point is that target, timestamped at the moment the glide ends,
// so the head of the trail and the vehicle body always move together.

import maplibregl from './maplibre.js';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ScatterplotLayer, TextLayer, IconLayer, LineLayer, PathLayer } from '@deck.gl/layers';
import { RouteIndex } from './snap.js';
import { TripsLayer } from '@deck.gl/geo-layers';
import { serviceColour } from './colours.js';

const CASTLE = [-3.2008, 55.9486];
const BASE = Date.now();
const nowS = () => (Date.now() - BASE) / 1000;
const TRAIL_S = 100;
const FONT = 'Inter, "SF Pro Text", system-ui, -apple-system, "Segoe UI", sans-serif';
const ADDITIVE = {
  depthCompare: 'always',
  blendColorOperation: 'add',
  blendColorSrcFactor: 'src-alpha',
  blendColorDstFactor: 'one',
  blendAlphaOperation: 'add',
  blendAlphaSrcFactor: 'one',
  blendAlphaDstFactor: 'one',
};

// ------------------------------------------------------------ colour modes

const SPEED_RAMP = [
  [4, [220, 38, 38]], // crawling
  [10, [234, 88, 12]],
  [18, [234, 179, 8]],
  [30, [22, 163, 74]],
  [Infinity, [8, 145, 178]], // flying
];
const speedColour = (k) => (k == null ? [148, 148, 160] : SPEED_RAMP.find(([max]) => k < max)[1]);
function delayColour(s) {
  if (s == null) return [148, 148, 160];
  if (s < -90) return [37, 99, 235]; // early
  if (s <= 120) return [22, 163, 74]; // on time
  if (s <= 300) return [234, 179, 8]; // a bit late
  return [220, 38, 38]; // late
}

export const COLOUR_MODES = {
  service: { label: 'Service', legend: null },
  speed: { label: 'Speed', legend: [['< 4 km/h', SPEED_RAMP[0][1]], ['< 10', SPEED_RAMP[1][1]], ['< 18', SPEED_RAMP[2][1]], ['< 30', SPEED_RAMP[3][1]], ['30+', SPEED_RAMP[4][1]]] },
  delay: { label: 'Punctuality', legend: [['Early', [37, 99, 235]], ['On time', [22, 163, 74]], ['2–5 late', [234, 179, 8]], ['5+ late', [220, 38, 38]]] },
};

// ------------------------------------------------------------ marker icons

// A disc with a point on the side it's heading towards. One small SVG per
// colour, cached and packed into deck.gl's icon atlas.
const ICON = 48;
const CX = 24;
const CY = 27;
const icons = new Map();
function markerIcon(rgb, pointed, dark) {
  const id = `${rgb.join(',')}|${pointed ? 'p' : 'c'}|${dark ? 'd' : 'l'}`;
  let icon = icons.get(id);
  if (!icon) {
    const fill = `rgb(${rgb.join(',')})`;
    const stroke = dark ? '#14161a' : '#ffffff';
    const shape = pointed
      ? `<path d="M24 3.5 L35 19.6 A13 13 0 1 1 13 19.6 Z" fill="${fill}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>`
      : `<circle cx="${CX}" cy="${CY}" r="13" fill="${fill}" stroke="${stroke}" stroke-width="3"/>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON}" height="${ICON}" viewBox="0 0 ${ICON} ${ICON}">${shape}</svg>`;
    icon = { id, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width: ICON, height: ICON, anchorX: CX, anchorY: CY };
    icons.set(id, icon);
  }
  return icon;
}

const shortestTurn = (from, to) => ((to - from + 540) % 360) - 180;

export class LiveMap {
  constructor(container, { theme = 'light', styleUrl, center = [-3.1883, 55.9533], zoom = 12.4, onPick = () => {}, onViewChange = () => {}, onFollowEnd = () => {} } = {}) {
    this.theme = theme;
    this.styleUrl = styleUrl;
    this.onPick = onPick;
    this.onViewChange = onViewChange;
    this.onFollowEnd = onFollowEnd;
    this.entries = new Map();
    this.seeds = new Map();
    this.trailVersion = 0;
    this.ghosts = [];
    this.bunches = [];
    this.stops = [];
    this.heritage = [];
    this.events = [];
    this.favStops = new Set();
    this.favServices = new Set();
    this.home = null;
    this.walkKmh = 4.8;
    this.layers = { trails: true, stops: true, heritage: true, ghosts: true, events: true, rings: true, bunching: true };
    this.colourMode = 'service';
    this.night = 0;
    this.filter = null;
    this.selectedId = null;
    this.followId = null;
    this.orbit = false;
    this.replay = null;
    this.gunAt = 0;
    this.interval = 20;
    this.radar = null; // { host, frames, index, on }
    this.routes = null; // RouteIndex, once route shapes arrive
    this.routeLines = {};

    this.map = new maplibregl.Map({
      container,
      style: styleUrl,
      center,
      zoom,
      minZoom: 9,
      maxZoom: 18.5,
      maxPitch: 75,
      attributionControl: { compact: true },
    });
    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    this.overlay = new MapboxOverlay({
      interleaved: false,
      layers: [],
      getCursor: ({ isHovering }) => (isHovering ? 'pointer' : 'grab'),
      onClick: (info) => {
        if (!info.object) {
          this.selectedId = null;
          this.onPick(null);
        }
      },
    });
    this.map.addControl(this.overlay);
    this.map.on('moveend', () => this.onViewChange(this.view()));
    this.map.on('style.load', () => {
      this.applyTint();
      this.applyRadar();
    });
    const stopCamera = (e) => {
      if (!e.originalEvent) return;
      if (this.followId) {
        this.followId = null;
        this.onFollowEnd();
      }
      this.orbit = false;
    };
    this.map.on('dragstart', stopCamera);
    this.map.on('wheel', stopCamera);
    this.raf = requestAnimationFrame(this.frame);
  }

  view() {
    const b = this.map.getBounds();
    return { zoom: this.map.getZoom(), pitch: this.map.getPitch(), bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
  }

  setTheme(theme, styleUrl) {
    this.theme = theme;
    const key = (s) => (typeof s === 'string' ? s : s?.name);
    if (styleUrl && key(styleUrl) !== key(this.styleUrl)) {
      this.styleUrl = styleUrl;
      this.map.setStyle(styleUrl);
    }
  }

  flyTo(lon, lat, zoom = 15.5) {
    this.map.flyTo({ center: [lon, lat], zoom, speed: 1.2, curve: 1.5, essential: true });
  }

  // ------------------------------------------------------------ camera

  set3D(on) {
    this.map.easeTo({ pitch: on ? 58 : 0, bearing: on ? -18 : 0, zoom: Math.max(this.map.getZoom(), on ? 14.2 : 0), duration: 1600, essential: true });
  }

  setOrbit(on) {
    this.orbit = on;
    if (on && this.map.getPitch() < 30) this.set3D(true);
  }

  follow(id) {
    this.followId = id;
    this.followBearing = this.map.getBearing();
    this.followStart = nowS();
    this.orbit = false;
  }

  // ------------------------------------------------------------ data in

  seedTrails({ now, trails }) {
    const t = nowS();
    for (const [id, pts] of Object.entries(trails || {})) {
      this.seeds.set(id, pts.map(([lon, lat, ms]) => [[lon, lat], t - (now - ms) / 1000]));
    }
  }

  updateVehicles({ vehicles, interval, bunches }) {
    this.interval = interval || this.interval;
    if (bunches) this.bunches = bunches;
    const t = nowS();
    const glide = this.interval * 1.08; // slightly longer than the poll, so motion never pauses
    const seen = new Set();
    for (const v of vehicles) {
      seen.add(v.id);
      let e = this.entries.get(v.id);
      if (!e) {
        const seed = this.seeds.get(v.id);
        this.seeds.delete(v.id);
        e = { id: v.id, v, from: [v.lon, v.lat], to: [v.lon, v.lat], t0: t, dur: 0.001, trail: [[v.lon, v.lat]], times: [t], missed: 0, born: seed ? t - 5 : t, fixAt: t };
        if (seed?.length > 1) {
          // pick up the trail from the server's recent history, then glide on
          const last = seed.at(-1);
          e.trail = seed.map((p) => p[0]).concat([[v.lon, v.lat]]);
          e.times = seed.map((p) => p[1]).concat([t + glide]);
          e.from = last[0];
          e.dur = glide;
          e.trail[e.trail.length - 2] = last[0];
          e.times[e.times.length - 2] = t;
        }
        this.entries.set(v.id, e);
        continue;
      }
      const cur = this.position(e, t);
      const jump = Math.hypot(cur[0] - v.lon, (cur[1] - v.lat) * 1.8);
      e.v = v;
      e.missed = 0;
      e.fixAt = t;
      if (jump > 0.03) {
        e.from = e.to = [v.lon, v.lat];
        e.trail = [[v.lon, v.lat]];
        e.times = [t];
        e.dur = 0.001;
        e.track = null;
        continue;
      }
      e.from = cur;
      e.to = [v.lon, v.lat];
      e.t0 = t;
      e.dur = glide;
      // the old target (slightly in the future) becomes "here, now"
      e.trail.pop();
      e.times.pop();
      e.trail.push(cur);
      e.times.push(t);
      // follow the road if we know this service's route
      const key = this.routes?.keyFor(v.service, v.mode);
      const plan = key ? this.routes.plan(key, cur, e.to) : null;
      if (plan) {
        e.track = plan;
        e.to = this.routes.pointAt(plan.li, plan.m1);
        const span = plan.m1 - plan.m0 || 1e-9;
        for (const { m, p } of this.routes.between(plan.li, plan.m0, plan.m1)) {
          e.trail.push(p);
          e.times.push(t + glide * ((m - plan.m0) / span));
        }
      } else e.track = null;
      e.trail.push(e.to);
      e.times.push(t + glide);
      while (e.times.length > 2 && e.times[1] < t - TRAIL_S) {
        e.trail.shift();
        e.times.shift();
      }
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id) && ++e.missed > 2) this.entries.delete(id);
    }
    this.trailVersion++;
  }

  setRoutes(payload) {
    this.routes = new RouteIndex(payload);
    this.routeLines = payload?.services || {};
  }

  setGhosts(g) { this.ghosts = g || []; }
  setStops(s) { this.stops = s || []; }
  setHeritage(h) { this.heritage = h || []; }
  setEvents(ev) { this.events = (ev || []).filter((e) => e.lat != null && e.lon != null); }
  setFavourites(stops, services) {
    this.favStops = new Set((stops || []).map((s) => s.code));
    this.favServices = new Set((services || []).map(String));
  }
  setHome(home, walkKmh) {
    this.home = home;
    if (walkKmh) this.walkKmh = walkKmh;
  }
  setLayers(l) { this.layers = { ...this.layers, ...l }; }
  setFilter(service) { this.filter = service || null; }
  setColourMode(m) {
    this.colourMode = m;
    this.trailVersion++;
  }
  setNight(n) { this.night = n; }

  // Sky light: tint the base map only (under labels and everything that moves),
  // so after dark the streets dim while vehicles stay bright.
  setTint(rgba) {
    this.tint = rgba;
    this.applyTint();
  }

  applyTint() {
    const m = this.map;
    const style = m.getStyle?.();
    if (!style) return;
    const parsed = /rgba?\(([^)]+)\)/.exec(this.tint || '');
    const [r, g, b, a] = parsed ? parsed[1].split(',').map(Number) : [0, 0, 0, 0];
    const colour = `rgb(${r}, ${g}, ${b})`;
    const opacity = parsed ? Math.min(0.55, (a ?? 1) * 1.25) : 0;
    if (!m.getSource('sky-tint')) {
      m.addSource('sky-tint', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } },
      });
      const firstSymbol = style.layers.find((l) => l.type === 'symbol')?.id;
      m.addLayer({ id: 'sky-tint', type: 'fill', source: 'sky-tint', paint: { 'fill-color': colour, 'fill-opacity': opacity, 'fill-opacity-transition': { duration: 3000 }, 'fill-color-transition': { duration: 3000 } } }, firstSymbol);
    } else {
      m.setPaintProperty('sky-tint', 'fill-color', colour);
      m.setPaintProperty('sky-tint', 'fill-opacity', opacity);
    }
  }
  fireGun() { this.gunAt = nowS(); }
  setReplay(r) { this.replay = r; }

  vehiclePosition(id) {
    const e = this.entries.get(id);
    return e ? this.position(e, nowS()) : null;
  }

  colourOf(v) {
    if (this.colourMode === 'speed') return speedColour(v.speedKmh);
    if (this.colourMode === 'delay') return delayColour(v.delayS);
    return serviceColour(v.service, v.mode);
  }

  // ------------------------------------------------------------ rain radar

  setRadar(data, on) {
    if (data) this.radar = { host: data.host, frames: data.frames, index: -1, on, startedAt: performance.now() };
    else if (this.radar) {
      this.radar.on = on;
      this.radar.startedAt = performance.now();
      this.radar.index = -1;
    }
    this.applyRadar();
  }

  applyRadar() {
    const r = this.radar;
    const m = this.map;
    const style = m.getStyle?.();
    if (!style) return;
    for (const l of style.layers.filter((l) => l.id.startsWith('radar-'))) m.removeLayer(l.id);
    for (const id of Object.keys(style.sources || {}).filter((id) => id.startsWith('radar-'))) m.removeSource(id);
    if (!r?.on || !r.frames.length) return;
    // insert below place labels so street names stay readable
    const firstSymbol = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    r.frames.forEach((f, i) => {
      m.addSource(`radar-${i}`, {
        type: 'raster',
        tiles: [`${r.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`],
        tileSize: 256,
        maxzoom: 7,
        attribution: '<a href="https://www.rainviewer.com" target="_blank">Weather data by RainViewer</a>',
      });
      m.addLayer(
        { id: `radar-${i}`, type: 'raster', source: `radar-${i}`, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 350 }, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } },
        firstSymbol,
      );
    });
    r.index = -1;
  }

  radarTick() {
    const r = this.radar;
    if (!r?.on || !r.frames.length) return null;
    // loop the last two hours every ~7 s, pausing on the newest frame
    const n = r.frames.length;
    const step = Math.floor((performance.now() - r.startedAt) / 550) % (n + 5);
    const idx = Math.min(step, n - 1);
    if (idx !== r.index) {
      for (let i = 0; i < n; i++) {
        if (this.map.getLayer(`radar-${i}`)) this.map.setPaintProperty(`radar-${i}`, 'raster-opacity', i === idx ? 0.62 : 0);
      }
      r.index = idx;
    }
    return r.frames[idx]?.time ?? null;
  }

  // ------------------------------------------------------------ animation

  position(e, t) {
    const f = Math.min(1, Math.max(0, (t - e.t0) / e.dur));
    if (e.track && this.routes) {
      const { li, m0, m1 } = e.track;
      return this.routes.pointAt(li, m0 + (m1 - m0) * f);
    }
    return [e.from[0] + (e.to[0] - e.from[0]) * f, e.from[1] + (e.to[1] - e.from[1]) * f];
  }

  // Which way the vehicle is pointing: along the road when we're following
  // one, otherwise the heading from its last two fixes.
  headingOf(e, t) {
    if (e.track && this.routes && Math.abs(e.track.m1 - e.track.m0) > 1) {
      const f = Math.min(1, Math.max(0, (t - e.t0) / e.dur));
      const { li, m0, m1 } = e.track;
      e.h = this.routes.headingAt(li, m0 + (m1 - m0) * f, m1 >= m0);
    } else if (e.v.heading != null) e.h = e.v.heading;
    return e.h ?? null;
  }

  frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden) return;
    try {
      this.radarFrame = this.radarTick();
      this.camera();
      this.overlay.setProps({ layers: this.replay ? this.replayLayers() : this.liveLayers() });
    } catch (err) {
      console.error(err);
    }
  };

  camera() {
    if (this.followId) {
      const e = this.entries.get(this.followId);
      if (!e) {
        this.followId = null;
        this.onFollowEnd();
        return;
      }
      const pos = this.position(e, nowS());
      const target = this.headingOf(e, nowS()) ?? this.followBearing;
      this.followBearing += shortestTurn(this.followBearing, target) * 0.02;
      const settle = Math.min(1, (nowS() - this.followStart) / 2.5);
      const c = this.map.getCenter();
      const ease = 0.08 + settle * 0.5;
      this.map.jumpTo({
        center: [c.lng + (pos[0] - c.lng) * ease, c.lat + (pos[1] - c.lat) * ease],
        bearing: this.followBearing,
        pitch: this.map.getPitch() + (64 - this.map.getPitch()) * 0.04,
        zoom: this.map.getZoom() + (16.6 - this.map.getZoom()) * 0.04,
      });
    } else if (this.orbit && !this.map.isMoving()) {
      this.map.setBearing(this.map.getBearing() + 0.06);
    }
  }

  liveLayers() {
    const t = nowS();
    const zoom = this.map.getZoom();
    const dark = this.theme === 'dark';
    const night = this.night;
    const list = [...this.entries.values()];
    const vis = this.filter ? list.filter((e) => e.v.service === this.filter) : list;
    for (const e of vis) {
      e.pos = this.position(e, t);
      this.headingOf(e, t);
      e.alpha = Math.min(1, (t - e.born) / 1.2);
    }
    const colour = (e, a = 255) => [...this.colourOf(e.v), Math.round(a * (e.alpha ?? 1))];
    const pulse = (Math.sin(t * 2.4) + 1) / 2;
    const layers = [];

    // spotlighting a service draws its whole route underneath
    if (this.filter && this.routes) {
      const key = this.routes.keyFor(this.filter, this.filter.startsWith('T') ? 'tram' : 'bus') || this.routes.keyFor(this.filter, 'bus');
      const lines = key ? this.routeLines[key] : null;
      if (lines?.length) {
        const c = vis[0] ? this.colourOf(vis[0].v) : serviceColour(this.filter);
        layers.push(
          new PathLayer({
            id: 'route-casing',
            data: lines,
            getPath: (l) => l,
            getColor: dark ? [20, 22, 26, 200] : [255, 255, 255, 230],
            widthMinPixels: 8,
            capRounded: true,
            jointRounded: true,
          }),
          new PathLayer({
            id: 'route-line',
            data: lines,
            getPath: (l) => l,
            getColor: [...c, 170],
            widthMinPixels: 4,
            capRounded: true,
            jointRounded: true,
            updateTriggers: { getColor: this.filter },
          }),
        );
      }
    }

    // walking-time rings around home
    if (this.layers.rings && this.home && zoom >= 12.5) {
      const mPerMin = (this.walkKmh * 1000) / 60 / 1.3;
      const rings = [5, 10, 15, 20].map((m) => ({ m, r: m * mPerMin }));
      layers.push(
        new ScatterplotLayer({
          id: 'rings',
          data: rings,
          getPosition: () => [this.home.lon, this.home.lat],
          getRadius: (d) => d.r,
          radiusUnits: 'meters',
          filled: true,
          stroked: true,
          getFillColor: (d) => [37, 99, 235, d.m === 5 ? 14 : 6],
          getLineColor: [37, 99, 235, 110],
          lineWidthMinPixels: 1.2,
        }),
        new TextLayer({
          id: 'ring-labels',
          data: rings,
          getPosition: (d) => [this.home.lon, this.home.lat + d.r / 111320],
          getText: (d) => `${d.m} min walk`,
          getSize: 11,
          getColor: [37, 99, 235, 220],
          fontFamily: FONT,
          fontWeight: 600,
          getPixelOffset: [0, -8],
          background: true,
          getBackgroundColor: dark ? [20, 22, 26, 200] : [255, 255, 255, 210],
          backgroundPadding: [5, 2],
        }),
      );
    }

    if (this.layers.stops && zoom >= 14.2) {
      layers.push(
        new ScatterplotLayer({
          id: 'stops',
          data: this.stops,
          getPosition: (s) => [s.lon, s.lat],
          getRadius: (s) => (this.favStops.has(s.code) ? 6 : 4),
          radiusUnits: 'pixels',
          getFillColor: (s) => (this.favStops.has(s.code) ? [200, 162, 74, 255] : dark ? [40, 44, 52, 255] : [255, 255, 255, 255]),
          getLineColor: (s) => (this.favStops.has(s.code) ? [255, 255, 255, 255] : [120, 120, 130, 200]),
          stroked: true,
          lineWidthMinPixels: 1.5,
          pickable: true,
          updateTriggers: { getRadius: [...this.favStops].join(), getFillColor: [this.theme, [...this.favStops].join()] },
          onClick: (info) => this.onPick({ type: 'stop', stop: info.object }),
        }),
      );
    }

    if (this.layers.heritage && zoom >= 15) {
      layers.push(
        new ScatterplotLayer({
          id: 'heritage',
          data: this.heritage,
          getPosition: (h) => [h.lon, h.lat],
          getRadius: 5,
          radiusUnits: 'pixels',
          getFillColor: [200, 162, 74, 110],
          getLineColor: [176, 132, 40, 220],
          stroked: true,
          lineWidthMinPixels: 1,
          pickable: true,
          onClick: (info) => this.onPick({ type: 'heritage', item: info.object }),
        }),
      );
    }

    // what's on today, as gently pulsing pins
    if (this.layers.events && this.events.length && zoom >= 12) {
      layers.push(
        new ScatterplotLayer({
          id: 'event-halo',
          data: this.events,
          getPosition: (e) => [e.lon, e.lat],
          getRadius: 9 + pulse * 5,
          radiusUnits: 'pixels',
          getFillColor: [236, 72, 153, 40],
          updateTriggers: { getRadius: pulse },
        }),
        new ScatterplotLayer({
          id: 'events',
          data: this.events,
          getPosition: (e) => [e.lon, e.lat],
          getRadius: 6,
          radiusUnits: 'pixels',
          getFillColor: [236, 72, 153, 240],
          getLineColor: [255, 255, 255, 255],
          stroked: true,
          lineWidthMinPixels: 2,
          pickable: true,
          onClick: (info) => this.onPick({ type: 'event', event: info.object }),
        }),
      );
    }

    if (this.layers.trails) {
      layers.push(
        new TripsLayer({
          id: 'trails',
          data: vis,
          getPath: (e) => e.trail,
          getTimestamps: (e) => e.times,
          getColor: (e) => this.colourOf(e.v),
          opacity: dark ? 0.75 : 0.5 + night * 0.35,
          widthMinPixels: zoom > 14 ? 4 : 3,
          capRounded: true,
          jointRounded: true,
          fadeTrail: true,
          trailLength: TRAIL_S,
          currentTime: t,
          updateTriggers: { getPath: this.trailVersion, getTimestamps: this.trailVersion, getColor: [this.trailVersion, this.colourMode] },
        }),
      );
      if (night > 0.3) {
        layers.push(
          new TripsLayer({
            id: 'trails-glow',
            data: vis,
            getPath: (e) => e.trail,
            getTimestamps: (e) => e.times,
            getColor: (e) => this.colourOf(e.v),
            opacity: 0.22 * night,
            widthMinPixels: zoom > 14 ? 12 : 9,
            capRounded: true,
            jointRounded: true,
            fadeTrail: true,
            trailLength: TRAIL_S * 0.7,
            currentTime: t,
            updateTriggers: { getPath: this.trailVersion, getTimestamps: this.trailVersion, getColor: [this.trailVersion, this.colourMode] },
          }),
        );
      }
    }

    if (this.layers.ghosts && this.ghosts.length) {
      layers.push(
        new ScatterplotLayer({
          id: 'ghosts',
          data: this.ghosts,
          getPosition: (g) => [g.lon, g.lat],
          getRadius: 9 + pulse * 6,
          radiusUnits: 'pixels',
          getFillColor: (g) => [...serviceColour(g.service, g.mode), 30],
          getLineColor: (g) => [...serviceColour(g.service, g.mode), 90 + pulse * 90],
          stroked: true,
          lineWidthMinPixels: 1.5,
          pickable: true,
          updateTriggers: { getRadius: pulse, getLineColor: pulse },
          onClick: (info) => this.onPick({ type: 'ghost', ghost: info.object }),
        }),
        new TextLayer({
          id: 'ghost-labels',
          data: this.ghosts,
          getPosition: (g) => [g.lon, g.lat],
          getText: (g) => g.service,
          getSize: 10,
          getColor: (g) => [...serviceColour(g.service, g.mode), 150],
          fontFamily: FONT,
          fontWeight: 700,
        }),
      );
    }

    // bunched buses: a throbbing link between the pair
    if (this.layers.bunching && this.bunches.length) {
      const pairs = this.bunches
        .map((b) => ({ b, a: this.entries.get(b.a)?.pos, c: this.entries.get(b.b)?.pos }))
        .filter((p) => p.a && p.c && (!this.filter || p.b.service === this.filter));
      layers.push(
        new LineLayer({
          id: 'bunch-links',
          data: pairs,
          getSourcePosition: (p) => p.a,
          getTargetPosition: (p) => p.c,
          getColor: [220, 38, 38, 120 + pulse * 120],
          getWidth: 3 + pulse * 2,
          widthUnits: 'pixels',
          updateTriggers: { getSourcePosition: t, getTargetPosition: t, getColor: pulse, getWidth: pulse },
        }),
        new TextLayer({
          id: 'bunch-labels',
          data: zoom >= 13 ? pairs : [],
          getPosition: (p) => [(p.a[0] + p.c[0]) / 2, (p.a[1] + p.c[1]) / 2],
          getText: (p) => `${p.b.service}s bunched`,
          getSize: 10,
          getColor: [255, 255, 255, 255],
          getPixelOffset: [0, -16],
          fontFamily: FONT,
          fontWeight: 700,
          background: true,
          getBackgroundColor: [220, 38, 38, 230],
          backgroundPadding: [5, 2],
          updateTriggers: { getPosition: t },
        }),
      );
    }

    // glow under vehicles after dark
    if (night > 0.3) {
      layers.push(
        new ScatterplotLayer({
          id: 'glow',
          data: vis,
          getPosition: (e) => e.pos,
          getRadius: (e) => (e.v.mode === 'tram' ? 26 : 19),
          radiusUnits: 'pixels',
          getFillColor: (e) => colour(e, 62 * night),
          updateTriggers: { getPosition: t, getFillColor: [t, this.colourMode] },
        }),
      );
    }

    // a soft ripple whenever a vehicle reports a fresh position
    const pinging = vis.filter((e) => t - e.fixAt < 1.1 && t - e.born > 2);
    if (pinging.length && zoom >= 12) {
      layers.push(
        new ScatterplotLayer({
          id: 'pings',
          data: pinging,
          getPosition: (e) => e.pos,
          getRadius: (e) => 10 + (t - e.fixAt) * 22,
          radiusUnits: 'pixels',
          filled: false,
          stroked: true,
          getLineColor: (e) => colour(e, 200 * (1 - (t - e.fixAt) / 1.1)),
          lineWidthMinPixels: 1.5,
          updateTriggers: { getPosition: t, getRadius: t, getLineColor: t },
        }),
      );
    }

    const selected = vis.find((e) => e.id === this.selectedId || e.id === this.followId);
    const highlighted = vis.filter((e) => this.favServices.has(e.v.service) || e === selected);
    if (highlighted.length) {
      layers.push(
        new ScatterplotLayer({
          id: 'halo',
          data: highlighted,
          getPosition: (e) => e.pos,
          getRadius: (e) => (e === selected ? 22 : 15) + pulse * 3,
          radiusUnits: 'pixels',
          getFillColor: (e) => colour(e, e === selected ? 80 : 40),
          updateTriggers: { getPosition: t, getRadius: [t, this.selectedId], getFillColor: [t, this.colourMode] },
        }),
      );
    }

    const markerSize = (e) => (e.v.mode === 'tram' ? 40 : zoom < 11.5 ? 24 : 36);
    const bearing = this.map.getBearing();
    layers.push(
      new IconLayer({
        id: 'vehicles',
        data: vis,
        getPosition: (e) => e.pos,
        getIcon: (e) => markerIcon(this.colourOf(e.v), e.h != null, dark),
        // headings are compass bearings; markers face the screen, so allow for map rotation
        getAngle: (e) => (e.h == null ? 0 : -(e.h - bearing)),
        getSize: markerSize,
        sizeUnits: 'pixels',
        billboard: true,
        getColor: (e) => [255, 255, 255, Math.round(255 * e.alpha)],
        pickable: true,
        updateTriggers: { getPosition: t, getAngle: t, getColor: t, getIcon: [this.trailVersion, dark, this.colourMode], getSize: Math.round(zoom * 2) },
        onClick: (info) => {
          this.selectedId = info.object.id;
          this.onPick({ type: 'vehicle', vehicle: info.object.v, id: info.object.id });
        },
      }),
    );
    if (zoom >= 11.5) {
      layers.push(
        new TextLayer({
          id: 'labels',
          data: vis,
          getPosition: (e) => e.pos,
          getText: (e) => (e.v.mode === 'tram' ? 'T' : e.v.service),
          getSize: (e) => (e.v.mode === 'tram' ? 11 : e.v.service.length > 2 ? 8.5 : 10),
          getColor: (e) => [255, 255, 255, 255 * e.alpha],
          fontFamily: FONT,
          fontWeight: 700,
          characterSet: 'auto',
          updateTriggers: { getPosition: t, getColor: t },
        }),
      );
    }

    if (this.home) {
      layers.push(
        new ScatterplotLayer({
          id: 'home',
          data: [this.home],
          getPosition: (h) => [h.lon, h.lat],
          getRadius: 7 + pulse * 2,
          radiusUnits: 'pixels',
          getFillColor: [37, 99, 235, 230],
          getLineColor: [255, 255, 255, 255],
          stroked: true,
          lineWidthMinPixels: 3,
          updateTriggers: { getRadius: pulse },
        }),
      );
    }

    // One O'Clock Gun: three expanding smoke rings over the Castle
    const since = t - this.gunAt;
    if (this.gunAt && since < 6) {
      const rings = [0, 0.5, 1.1].map((d) => ({ k: Math.max(0, since - d) })).filter((r) => r.k > 0);
      layers.push(
        new ScatterplotLayer({
          id: 'gun',
          data: rings,
          getPosition: () => CASTLE,
          getRadius: (r) => 10 + r.k * 70,
          radiusUnits: 'pixels',
          getFillColor: (r) => [120, 120, 120, Math.max(0, 90 - r.k * 18)],
          getLineColor: (r) => [80, 80, 80, Math.max(0, 160 - r.k * 30)],
          stroked: true,
          lineWidthMinPixels: 2,
          updateTriggers: { getRadius: t, getFillColor: t, getLineColor: t },
        }),
      );
    }
    return layers;
  }

  replayLayers() {
    const r = this.replay;
    return [
      new TripsLayer({
        id: 'replay',
        data: r.trips,
        getPath: (d) => d.path,
        getTimestamps: (d) => d.timestamps,
        getColor: (d) => serviceColour(d.service, d.mode),
        opacity: 0.85,
        widthMinPixels: 2.5,
        capRounded: true,
        jointRounded: true,
        fadeTrail: true,
        trailLength: r.trail,
        currentTime: r.time,
      }),
      new TripsLayer({
        id: 'replay-glow',
        data: r.trips,
        getPath: (d) => d.path,
        getTimestamps: (d) => d.timestamps,
        getColor: (d) => serviceColour(d.service, d.mode),
        opacity: 0.18,
        widthMinPixels: 9,
        capRounded: true,
        jointRounded: true,
        fadeTrail: true,
        trailLength: r.trail * 0.5,
        currentTime: r.time,
        parameters: ADDITIVE,
      }),
    ];
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.map.remove();
  }
}
