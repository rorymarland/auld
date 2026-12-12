import { config } from './config.js';

// Wall-clock parts in the city's time zone, whatever the host's zone is.
export function localParts(date = new Date(), tz = config.timezone) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1; // 1=Mon..7=Sun
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
    dow,
    minutesOfDay: Number(p.hour) * 60 + Number(p.minute),
  };
}

export function todayLocal() {
  return localParts().date;
}

// Offset in minutes between UTC and the city's zone at a given instant.
function zoneOffsetMin(date, tz = config.timezone) {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10), p.hour, p.minute, p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

// Turn a local "HH:MM" into an absolute Date, choosing the nearest day
// (a bare time near midnight can mean yesterday or tomorrow).
export function localHmToDate(hm, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(hm).trim());
  if (!m) return null;
  const p = localParts(now);
  const base = Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10), +m[1], +m[2], +(m[3] || 0));
  let t = base - zoneOffsetMin(now) * 60000;
  const diff = t - now.getTime();
  if (diff < -12 * 3600e3) t += 86400e3;
  else if (diff > 12 * 3600e3) t -= 86400e3;
  return new Date(t);
}

// Parse the API's stamps: ISO with offset, ISO without offset (local), or HH:MM.
export function parseStamp(s, now = new Date()) {
  if (s === null || s === undefined || s === '') return null;
  const str = String(s);
  if (/^\d{1,2}:\d{2}/.test(str)) return localHmToDate(str, now);
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(str)) {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(str);
  if (!m) return null;
  const approx = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
  return new Date(approx.getTime() - zoneOffsetMin(approx) * 60000);
}

export function hmToMinutes(hm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
  return m ? +m[1] * 60 + +m[2] : null;
}
