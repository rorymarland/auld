import { config } from './config.js';
import { getSettings } from './db.js';
import { walkMinutes } from './geo.js';
import { localParts } from './time.js';
import { refreshTownspot, townspotState } from './sources/townspot.js';
import { refreshFestivals, festivalsState } from './sources/festivals.js';

export function startEvents() {
  refreshTownspot();
  refreshFestivals();
  setInterval(refreshTownspot, config.townspot.intervalMin * 60e3);
  setInterval(refreshFestivals, config.festivals.intervalMin * 60e3);
}

export function allEvents() {
  const merged = [...townspotState().events, ...festivalsState().events];
  const settings = getSettings();
  const origin = settings.home || config.cityCentre;
  const now = Date.now();
  return merged
    .filter((e) => !e.end || Date.parse(e.end) >= now - 3600e3 || (e.runLast && e.runLast >= localParts().date))
    .map((e) => ({
      ...e,
      walkMin: e.lat != null && e.lon != null ? walkMinutes(origin, e, settings.walkSpeedKmh) : null,
    }))
    .sort((a, b) => (Date.parse(a.start) || 0) - (Date.parse(b.start) || 0));
}

// Is the event on during a window? Multi-day runs count on every day of the run.
function overlaps(e, from, to) {
  const s = Date.parse(e.start);
  const en = Date.parse(e.end) || s + 2 * 3600e3;
  if (!Number.isNaN(s) && s <= to && en >= from) return true;
  if (e.runFirst && e.runLast) {
    const d0 = Date.parse(`${e.runFirst}T00:00:00`);
    const d1 = Date.parse(`${e.runLast}T23:59:59`);
    return d0 <= to && d1 >= from;
  }
  return false;
}

export function windowFor(when, now = new Date()) {
  const p = localParts(now);
  const midnight = now.getTime() - (p.hour * 3600 + p.minute * 60 + p.second) * 1000;
  switch (when) {
    case 'today':
      return [now.getTime(), midnight + 86400e3];
    case 'tonight':
      return [Math.max(now.getTime(), midnight + 17 * 3600e3), midnight + 86400e3 + 2 * 3600e3];
    case 'weekend': {
      const daysToSat = (6 - p.dow + 7) % 7;
      const sat = midnight + daysToSat * 86400e3;
      return [Math.max(now.getTime(), sat), sat + 2 * 86400e3];
    }
    case 'week':
      return [now.getTime(), midnight + 7 * 86400e3];
    default:
      return [now.getTime(), midnight + 31 * 86400e3];
  }
}

export function filterEvents(events, q = {}) {
  const [from, to] = windowFor(q.when || 'month');
  const text = (q.q || '').toLowerCase().trim();
  const cats = (q.categories || '').split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
  const maxWalk = q.walk ? +q.walk : null;
  return events.filter((e) => {
    if (!overlaps(e, from, to)) return false;
    if (q.free === 'true' && !e.free) return false;
    if (q.kids === 'true' && !e.kids) return false;
    if (q.source && e.source !== q.source) return false;
    if (maxWalk && (e.walkMin == null || e.walkMin > maxWalk)) return false;
    if (cats.length && !e.categories.some((c) => cats.includes(c.toLowerCase()))) return false;
    if (text && !`${e.title} ${e.description} ${e.venue} ${e.categories.join(' ')}`.toLowerCase().includes(text)) return false;
    return true;
  });
}

export function categoryCounts(events) {
  const counts = new Map();
  for (const e of events) for (const c of e.categories) counts.set(c, (counts.get(c) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([name, count]) => ({ name, count }));
}

export function eventsMeta() {
  return {
    townspot: { count: townspotState().events.length, updated: townspotState().at, neighbourhoods: townspotState().neighbourhoods.length },
    festivals: { count: festivalsState().events.length, updated: festivalsState().at, enabled: !!(config.festivals.key && config.festivals.secret) },
  };
}
