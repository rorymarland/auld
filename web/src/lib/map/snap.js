// Route snapping: find where a vehicle sits on its route's road line, and
// walk along that line between updates. Everything works in local metres
// (an equirectangular projection centred on Edinburgh, accurate to a few
// centimetres across the city).

const LAT0 = 55.95;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 111320;
const CELL = 120; // metres

const toXY = (lon, lat) => [lon * KX, lat * KY];
const toLonLat = (x, y) => [x / KX, y / KY];

export class RouteIndex {
  constructor(payload) {
    this.lines = []; // { key, xs, ys, cum, L }
    this.byKey = new Map(); // service key -> [lineIdx]
    this.grid = new Map(); // "cx|cy|key" -> [[lineIdx, segIdx]]
    for (const [key, lines] of Object.entries(payload?.services || {})) {
      for (const l of lines) this.add(key, l);
    }
  }

  add(key, coords) {
    const n = coords.length;
    if (n < 2) return;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    const cum = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      [xs[i], ys[i]] = toXY(coords[i][0], coords[i][1]);
      if (i) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    }
    const li = this.lines.push({ key, xs, ys, cum, L: cum[n - 1] }) - 1;
    if (!this.byKey.has(key)) this.byKey.set(key, []);
    this.byKey.get(key).push(li);
    for (let s = 0; s < n - 1; s++) {
      const x0 = Math.min(xs[s], xs[s + 1]), x1 = Math.max(xs[s], xs[s + 1]);
      const y0 = Math.min(ys[s], ys[s + 1]), y1 = Math.max(ys[s], ys[s + 1]);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
          const k = `${cx}|${cy}|${key}`;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push([li, s]);
        }
      }
    }
  }

  get size() {
    return this.lines.length;
  }

  keyFor(service, mode) {
    if (mode === 'tram') return this.byKey.has('TRAM') ? 'TRAM' : null;
    const k = String(service || '').toUpperCase();
    return this.byKey.has(k) ? k : null;
  }

  // Best projection onto each nearby line of this service: [{ li, m, d }]
  project(key, lon, lat, maxD = 45) {
    if (!key) return [];
    const [x, y] = toXY(lon, lat);
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    const best = new Map();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const [li, s] of this.grid.get(`${cx + dx}|${cy + dy}|${key}`) || []) {
          const L = this.lines[li];
          const ax = L.xs[s], ay = L.ys[s], bx = L.xs[s + 1], by = L.ys[s + 1];
          const vx = bx - ax, vy = by - ay;
          const len2 = vx * vx + vy * vy || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
          const d = Math.hypot(x - (ax + t * vx), y - (ay + t * vy));
          if (d <= maxD && (!best.has(li) || best.get(li).d > d)) best.set(li, { li, m: L.cum[s] + t * Math.sqrt(len2), d });
        }
      }
    }
    return [...best.values()];
  }

  segAt(L, m) {
    let lo = 0, hi = L.cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (L.cum[mid] <= m) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  pointAt(li, m) {
    const L = this.lines[li];
    const mm = Math.max(0, Math.min(L.L, m));
    const s = this.segAt(L, mm);
    const span = L.cum[s + 1] - L.cum[s] || 1e-9;
    const f = (mm - L.cum[s]) / span;
    return toLonLat(L.xs[s] + (L.xs[s + 1] - L.xs[s]) * f, L.ys[s] + (L.ys[s + 1] - L.ys[s]) * f);
  }

  // Compass heading of travel at measure m (forwards along the line).
  headingAt(li, m, forward = true) {
    const L = this.lines[li];
    const s = this.segAt(L, Math.max(0, Math.min(L.L - 0.01, m)));
    const dx = L.xs[s + 1] - L.xs[s], dy = L.ys[s + 1] - L.ys[s];
    const h = (Math.atan2(dx, dy) * 180) / Math.PI;
    return ((forward ? h : h + 180) + 360) % 360;
  }

  // The line's vertices strictly between m0 and m1 (either direction).
  between(li, m0, m1) {
    const L = this.lines[li];
    const out = [];
    if (m1 >= m0) {
      for (let i = this.segAt(L, m0) + 1; i < L.cum.length && L.cum[i] < m1; i++) out.push({ m: L.cum[i], p: toLonLat(L.xs[i], L.ys[i]) });
    } else {
      for (let i = this.segAt(L, m0); i >= 0 && L.cum[i] > m1; i--) if (L.cum[i] < m0) out.push({ m: L.cum[i], p: toLonLat(L.xs[i], L.ys[i]) });
    }
    return out;
  }

  // Plan a glide from the vehicle's current drawn position to its new fix.
  // Returns { li, m0, m1 } or null when the move doesn't follow the route.
  plan(key, from, to) {
    if (!key) return null;
    const a = this.project(key, from[0], from[1]);
    if (!a.length) return null;
    const b = this.project(key, to[0], to[1]);
    if (!b.length) return null;
    const straight = Math.hypot((from[0] - to[0]) * KX, (from[1] - to[1]) * KY);
    let best = null;
    for (const pa of a) {
      for (const pb of b) {
        if (pa.li !== pb.li) continue;
        const along = pb.m - pa.m;
        // Lines are drawn in one direction; a vehicle can run either way
        // along them (a route relation is often reused both ways).
        const len = Math.abs(along);
        if (len > 2500) continue;
        if (straight > 25 && len > straight * 2.6 + 60) continue; // would loop the long way round
        const cost = len + (pa.d + pb.d) * 3;
        if (!best || cost < best.cost) best = { li: pa.li, m0: pa.m, m1: pb.m, cost };
      }
    }
    return best;
  }
}
