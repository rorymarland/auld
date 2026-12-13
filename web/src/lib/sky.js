// Sun and moon, worked out locally (no API). Accurate to well under a degree,
// which is plenty for lighting the map and drawing a sun arc.

const rad = Math.PI / 180;
const dayMs = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const toDays = (date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000;
const e = rad * 23.4397;

function solarMeanAnomaly(d) {
  return rad * (357.5291 + 0.98560028 * d);
}
function eclipticLongitude(M) {
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  return M + C + rad * 102.9372 + Math.PI;
}
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;

// Sun altitude in degrees above the horizon.
export function sunAltitude(date = new Date(), lat = 55.9533, lon = -3.1883) {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const M = solarMeanAnomaly(d);
  const L = eclipticLongitude(M);
  const dec = declination(L, 0);
  const H = siderealTime(d, lw) - rightAscension(L, 0);
  return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / rad;
}

// Sun azimuth (compass degrees, 0 = north) and altitude, for lighting 3D buildings.
export function sunPosition(date = new Date(), lat = 55.9533, lon = -3.1883) {
  const lw = rad * -lon;
  const phi = rad * lat;
  const d = toDays(date);
  const L = eclipticLongitude(solarMeanAnomaly(d));
  const dec = declination(L, 0);
  const H = siderealTime(d, lw) - rightAscension(L, 0);
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { az: (az / rad + 180 + 360) % 360, alt: sunAltitude(date, lat, lon) };
}

// The phase with the person's lighting choice applied: 'off' is always
// plain daylight; 'notwilight' keeps golden hour and night but skips the
// violet twilight and dusk washes.
export function skyFor(alt, pref = 'sun') {
  if (pref === 'off') return { name: skyPhase(alt).name, night: 0, tint: null };
  const p = skyPhase(alt);
  if (pref === 'notwilight' && (p.name === 'twilight' || p.name === 'dusk')) return { name: p.name, night: p.name === 'dusk' ? 0.6 : 0, tint: null };
  return p;
}

// The light the city is in right now, for tinting the map.
export function skyPhase(alt) {
  if (alt > 8) return { name: 'day', night: 0, tint: null };
  if (alt > 0) return { name: 'golden', night: 0, tint: `rgba(255, 170, 70, ${0.16 * (1 - alt / 8)})` };
  if (alt > -6) return { name: 'twilight', night: (-alt / 6) * 0.6, tint: `rgba(90, 70, 160, ${0.1 + (-alt / 6) * 0.14})` };
  if (alt > -12) return { name: 'dusk', night: 0.6 + ((-alt - 6) / 6) * 0.4, tint: `rgba(20, 28, 70, ${0.24 + ((-alt - 6) / 6) * 0.08})` };
  return { name: 'night', night: 1, tint: 'rgba(12, 18, 52, 0.32)' };
}

export const phaseLabel = { day: 'Daylight', golden: 'Golden hour', twilight: 'Twilight', dusk: 'Dusk', night: 'Night' };

// Moon phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter.
export function moonPhase(date = new Date()) {
  const synodic = 29.530588853;
  const knownNew = Date.UTC(2000, 0, 6, 18, 14) / dayMs;
  const p = ((date.valueOf() / dayMs - knownNew) / synodic) % 1;
  return p < 0 ? p + 1 : p;
}

export function moonName(p) {
  if (p < 0.03 || p > 0.97) return 'New moon';
  if (p < 0.22) return 'Waxing crescent';
  if (p < 0.28) return 'First quarter';
  if (p < 0.47) return 'Waxing gibbous';
  if (p < 0.53) return 'Full moon';
  if (p < 0.72) return 'Waning gibbous';
  if (p < 0.78) return 'Last quarter';
  return 'Waning crescent';
}

export const moonIllumination = (p) => (1 - Math.cos(2 * Math.PI * p)) / 2;

// Key moments of the day, found by stepping through it a minute at a time.
export function dayMarks(date = new Date(), lat = 55.9533, lon = -3.1883) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const marks = {};
  let prev = sunAltitude(start, lat, lon);
  for (let m = 1; m <= 1440; m++) {
    const t = new Date(start.getTime() + m * 60000);
    const a = sunAltitude(t, lat, lon);
    const up = (h) => prev < h && a >= h;
    const down = (h) => prev >= h && a < h;
    if (up(-6)) marks.civilDawn = t;
    if (up(-0.833)) marks.sunrise = t;
    if (up(6)) marks.goldenMorningEnds = t;
    if (down(6)) marks.goldenEveningStarts = t;
    if (down(-0.833)) marks.sunset = t;
    if (down(-6)) marks.civilDusk = t;
    if (!marks.noonAlt || a > marks.noonAlt) [marks.noonAlt, marks.noon] = [a, t];
    prev = a;
  }
  return marks;
}
