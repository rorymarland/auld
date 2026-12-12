const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Straight-line distance stretched by a detour factor, since streets are not
// straight. 1.3 is a common urban walking factor.
export function walkMinutes(a, b, speedKmh = 4.8, detour = 1.3) {
  if (!a || !b) return null;
  const metres = haversine(a, b) * detour;
  return Math.max(1, Math.ceil(metres / ((speedKmh * 1000) / 60)));
}

export function lerp(a, b, f) {
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

// Walk along a polyline [{lat,lon}] by a fraction of its total length.
export function alongPath(points, fraction) {
  if (points.length === 1) return { ...points[0], heading: 0 };
  const segs = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = haversine(points[i - 1], points[i]);
    segs.push(d);
    total += d;
  }
  let target = Math.min(Math.max(fraction, 0), 1) * total;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const f = segs[i] ? Math.min(target / segs[i], 1) : 0;
      return { ...lerp(points[i], points[i + 1], f), heading: bearing(points[i], points[i + 1]) };
    }
    target -= segs[i];
  }
  return { ...points[points.length - 1], heading: 0 };
}

export function pathLength(points) {
  let t = 0;
  for (let i = 1; i < points.length; i++) t += haversine(points[i - 1], points[i]);
  return t;
}
