// Auld's own map style, drawn from the self-hosted Protomaps tiles. Based on
// the Protomaps "light"/"dark" flavours, recoloured to sit with the app:
// warm paper land, soft greens for the parks and the Meadows, a gentle Forth
// blue, quiet roads so the buses are the stars, and 3D buildings up close.

import { layers, namedFlavor } from '@protomaps/basemaps';

const LIGHT = {
  ...namedFlavor('light'),
  background: '#ebe4d7',
  earth: '#ece5d8',
  park_a: '#dfead6',
  park_b: '#bfdcb2',
  wood_a: '#d8e5cf',
  wood_b: '#a9cf9b',
  scrub_a: '#e0e8d6',
  scrub_b: '#c4dbb5',
  pedestrian: '#f5f1ea',
  hospital: '#efe2e2',
  school: '#ece4d9',
  industrial: '#e6e4df',
  beach: '#efe5cc',
  sand: '#ebe3cf',
  water: '#a8d3e0',
  buildings: '#ddd2c0',
  minor_a: '#ffffff',
  minor_b: '#ffffff',
  minor_service: '#f8f5ef',
  major: '#ffffff',
  link: '#ffffff',
  highway: '#fbe3a6',
  highway_casing_early: '#e7c983',
  highway_casing_late: '#e7c983',
  major_casing_early: '#d3c7b4',
  major_casing_late: '#d3c7b4',
  minor_casing: '#d9cfbf',
  railway: '#b9aed0',
  boundaries: '#b7a9cf',
  roads_label_minor: '#8a8175',
  roads_label_major: '#6c6357',
  city_label: '#3d2f5a',
  subplace_label: '#7a6a96',
  ocean_label: '#5d97ab',
};

const DARK = {
  ...namedFlavor('dark'),
  background: '#15171c',
  earth: '#1b1e24',
  park_a: '#1f2a22',
  park_b: '#243427',
  water: '#203643',
  buildings: '#262a31',
  city_label: '#d9cdf2',
  subplace_label: '#a99cc7',
};

export function auldStyle(variant = 'light', origin = location.origin) {
  const flavor = variant === 'dark' ? DARK : LIGHT;
  const base = layers('protomaps', flavor, { lang: 'en' });
  const out = [];
  for (const l of base) {
    // the buses are the stars: keep shop and amenity icons for street level
    if (l.id === 'pois') {
      out.push({ ...l, minzoom: Math.max(l.minzoom ?? 0, 16) });
      continue;
    }
    if (l.id === 'buildings') {
      // flat footprints when zoomed out, real 3D blocks from street level
      out.push({ ...l, maxzoom: 14.5 });
      out.push({
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'protomaps',
        'source-layer': 'buildings',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': variant === 'dark'
            ? ['interpolate', ['linear'], ['coalesce', ['get', 'height'], 8], 0, '#262a31', 40, '#2f3440']
            : ['interpolate', ['linear'], ['coalesce', ['get', 'height'], 8], 0, '#f3ede3', 20, '#ece4d6', 50, '#e2d6c3', 90, '#d6c7b0'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'height'], 8]],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
          'fill-extrusion-opacity': 0.88,
        },
      });
      continue;
    }
    out.push(l);
  }
  return {
    version: 8,
    name: `auld-${variant}`,
    glyphs: `${origin}/assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/assets/sprites/${variant === 'dark' ? 'dark' : 'light'}`,
    sources: {
      protomaps: {
        type: 'vector',
        url: `pmtiles://${origin}/tiles/edinburgh.pmtiles`,
        attribution: '<a href="https://protomaps.com" target="_blank">Protomaps</a> © <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
      },
    },
    layers: out,
  };
}
