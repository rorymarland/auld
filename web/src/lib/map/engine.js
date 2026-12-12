// The live map. MapLibre draws the city; deck.gl draws everything that moves.
//
// The trick behind the smooth motion: the feed only reports positions every
// ~20 s. Each vehicle glides linearly from where it is drawn now to its newest
// reported position over one polling interval. Its trail is a TripsLayer path
// whose final point is that target, timestamped at the moment the glide ends,
// so the head of the trail and the vehicle body always move together.

import maplibregl from './maplibre.js';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ScatterplotLayer, TextLayer, IconLayer } from '@deck.gl/layers';
import { TripsLayer } from '@deck.gl/geo-layers';
import { serviceColour } from './colours.js';

const CASTLE = [-3.2008, 55.9486];
const BASE = Date.now();
const nowS = () => (Date.now() - BASE) / 1000;
const TRAIL_S = 100;
const FONT = 'Inter, "SF Pro Text", system-ui, -apple-system, "Segoe UI", sans-serif';

// Vehicle markers: a disc with a point on the side it's heading towards, so
// overlapping vehicles and their trails stay easy to tell apart. One small
// SVG per colour, cached and packed into deck.gl's icon atlas.
const ICON = 48; // drawing units; the disc centre is the rotation anchor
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

export class LiveMap {
  constructor(container, { theme = 'light', styleUrl, center = [-3.1883, 55.9533], zoom = 12.4, onPick = () => {}, onViewChange = () => {} } = {}) {
    this.theme = theme;
    this.styleUrl = styleUrl;
    this.onPick = onPick;
    this.onViewChange = onViewChange;
    this.entries = new Map();
    this.trailVersion = 0;
    this.ghosts = [];
    this.stops = [];
    this.heritage = [];
    this.favStops = new Set();
    this.favServices = new Set();
    this.home = null;
    this.layers = { trails: true, stops: true, heritage: true, ghosts: true };
    this.filter = null; // service number to spotlight
    this.selectedId = null;
    this.replay = null; // { trips, duration, time }
    this.gunAt = 0;
    this.interval = 20;

    this.map = new maplibregl.Map({
      container,
      style: styleUrl,
      center,
      zoom,
      minZoom: 9,
      maxZoom: 18,
      attributionControl: { compact: true },
      dragRotate: true,
      pitchWithRotate: true,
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
    this.raf = requestAnimationFrame(this.frame);
  }

  view() {
    const b = this.map.getBounds();
    return { zoom: this.map.getZoom(), bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
  }

  setTheme(theme, styleUrl) {
    this.theme = theme;
    if (styleUrl && styleUrl !== this.styleUrl) {
      this.styleUrl = styleUrl;
      this.map.setStyle(styleUrl);
    }
  }

  flyTo(lon, lat, zoom = 15.5) {
    this.map.flyTo({ center: [lon, lat], zoom, speed: 1.2, curve: 1.5, essential: true });
  }

  // ------------------------------------------------------------ data in

  updateVehicles({ vehicles, interval }) {
    this.interval = interval || this.interval;
    const t = nowS();
    const glide = this.interval * 1.08; // slightly longer than the poll, so motion never pauses
    const seen = new Set();
    for (const v of vehicles) {
      seen.add(v.id);
      let e = this.entries.get(v.id);
      if (!e) {
        e = { id: v.id, v, from: [v.lon, v.lat], to: [v.lon, v.lat], t0: t, dur: 0.001, trail: [[v.lon, v.lat]], times: [t], missed: 0, born: t };
        this.entries.set(v.id, e);
        continue;
      }
      const cur = this.position(e, t);
      const jump = Math.hypot(cur[0] - v.lon, (cur[1] - v.lat) * 1.8);
      e.v = v;
      e.missed = 0;
      if (jump > 0.03) {
        // teleport (depot, new journey or bad fix): do not draw a streak across the city
        e.from = e.to = [v.lon, v.lat];
        e.trail = [[v.lon, v.lat]];
        e.times = [t];
        e.dur = 0.001;
        continue;
      }
      e.from = cur;
      e.to = [v.lon, v.lat];
      e.t0 = t;
      e.dur = glide;
      // trail: keep points younger than the trail length, end at the target
      e.trail.push(e.to);
      e.times.push(t + glide);
      while (e.times.length > 2 && e.times[1] < t - TRAIL_S) {
        e.trail.shift();
        e.times.shift();
      }
      // the point we glide from must sit at "now" so the trail meets the body
      e.trail[e.trail.length - 2] = cur;
      e.times[e.times.length - 2] = t;
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id) && ++e.missed > 2) this.entries.delete(id);
    }
    this.trailVersion++;
  }

  setGhosts(g) {
    this.ghosts = g || [];
  }
  setStops(s) {
    this.stops = s || [];
  }
  setHeritage(h) {
    this.heritage = h || [];
  }
  setFavourites(stops, services) {
    this.favStops = new Set((stops || []).map((s) => s.code));
    this.favServices = new Set((services || []).map(String));
  }
  setHome(home) {
    this.home = home;
  }
  setLayers(l) {
    this.layers = { ...this.layers, ...l };
  }
  setFilter(service) {
    this.filter = service || null;
  }
  fireGun() {
    this.gunAt = nowS();
  }
  setReplay(r) {
    this.replay = r;
  }

  // ------------------------------------------------------------ animation

  position(e, t) {
    const f = Math.min(1, Math.max(0, (t - e.t0) / e.dur));
    return [e.from[0] + (e.to[0] - e.from[0]) * f, e.from[1] + (e.to[1] - e.from[1]) * f];
  }

  frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden) return;
    try {
      this.overlay.setProps({ layers: this.replay ? this.replayLayers() : this.liveLayers() });
    } catch (err) {
      console.error(err);
    }
  };

  liveLayers() {
    const t = nowS();
    const zoom = this.map.getZoom();
    const list = [...this.entries.values()];
    const vis = this.filter ? list.filter((e) => e.v.service === this.filter) : list;
    for (const e of vis) {
      e.pos = this.position(e, t);
      e.alpha = Math.min(1, (t - e.born) / 1.2); // fade in on arrival
    }
    const colour = (e, a = 255) => [...serviceColour(e.v.service, e.v.mode), Math.round(a * (e.alpha ?? 1))];
    const pulse = (Math.sin(t * 2.4) + 1) / 2;
    const layers = [];

    if (this.layers.stops && zoom >= 14.2) {
      layers.push(
        new ScatterplotLayer({
          id: 'stops',
          data: this.stops,
          getPosition: (s) => [s.lon, s.lat],
          getRadius: (s) => (this.favStops.has(s.code) ? 6 : 4),
          radiusUnits: 'pixels',
          getFillColor: (s) => (this.favStops.has(s.code) ? [200, 162, 74, 255] : this.theme === 'dark' ? [40, 44, 52, 255] : [255, 255, 255, 255]),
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

    if (this.layers.trails) {
      layers.push(
        new TripsLayer({
          id: 'trails',
          data: vis,
          getPath: (e) => e.trail,
          getTimestamps: (e) => e.times,
          getColor: (e) => serviceColour(e.v.service, e.v.mode),
          opacity: this.theme === 'dark' ? 0.75 : 0.55,
          widthMinPixels: zoom > 14 ? 4 : 3,
          capRounded: true,
          jointRounded: true,
          fadeTrail: true,
          trailLength: TRAIL_S,
          currentTime: t,
          updateTriggers: { getPath: this.trailVersion, getTimestamps: this.trailVersion, getColor: this.trailVersion },
        }),
      );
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

    const selected = vis.find((e) => e.id === this.selectedId);
    const highlighted = vis.filter((e) => this.favServices.has(e.v.service) || e === selected);
    if (highlighted.length) {
      layers.push(
        new ScatterplotLayer({
          id: 'halo',
          data: highlighted,
          getPosition: (e) => e.pos,
          getRadius: (e) => (e === selected ? 20 : 15) + pulse * 3,
          radiusUnits: 'pixels',
          getFillColor: (e) => colour(e, e === selected ? 70 : 40),
          updateTriggers: { getPosition: t, getRadius: [t, this.selectedId] },
        }),
      );
    }

    const dark = this.theme === 'dark';
    const markerSize = (e) => (e.v.mode === 'tram' ? 40 : zoom < 11.5 ? 24 : 36);
    layers.push(
      new IconLayer({
        id: 'vehicles',
        data: vis,
        getPosition: (e) => e.pos,
        getIcon: (e) => markerIcon(serviceColour(e.v.service, e.v.mode), e.v.heading != null, dark),
        getAngle: (e) => (e.v.heading == null ? 0 : -e.v.heading),
        getSize: markerSize,
        sizeUnits: 'pixels',
        getColor: (e) => [255, 255, 255, Math.round(255 * e.alpha)],
        pickable: true,
        updateTriggers: { getPosition: t, getAngle: t, getColor: t, getIcon: [this.trailVersion, dark], getSize: Math.round(zoom * 2) },
        onClick: (info) => {
          this.selectedId = info.object.id;
          this.onPick({ type: 'vehicle', vehicle: info.object.v });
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
    ];
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.map.remove();
  }
}
