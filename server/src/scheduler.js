// Leave Now nudges and the weekly digest.

import { config } from './config.js';
import { getSettings, listTrips, alreadyNotified, markNotified } from './db.js';
import { notify, channels } from './notify.js';
import { getDepartures } from './transit.js';
import { leaveInfo } from './planner.js';
import { localParts, hmToMinutes } from './time.js';
import { getWeather } from './sources/city.js';
import { allEvents, filterEvents } from './events.js';
import { scoreEvents } from './foryou.js';
import { warnOnce } from './http.js';

export function startScheduler() {
  setInterval(tick, 30_000);
  setTimeout(tick, 5000);
}

async function tick() {
  if (!channels().ntfy && !channels().homeAssistant) return;
  const settings = getSettings();
  const p = localParts();
  for (const trip of listTrips()) {
    if (!trip.enabled || !(trip.days || []).includes(p.dow)) continue;
    const from = hmToMinutes(trip.windowStart);
    const to = hmToMinutes(trip.windowEnd);
    if (from === null || to === null || p.minutesOfDay < from || p.minutesOfDay > to) continue;
    try {
      await checkTrip(trip, settings);
    } catch (e) {
      warnOnce(`trip-${trip.id}`, `Trip "${trip.name}" check failed: ${e.message}`);
    }
  }
  if (settings.digest?.enabled) await maybeDigest(settings, p);
}

export async function checkTrip(trip, settings, { force = false } = {}) {
  const board = await getDepartures(trip.stopCode);
  const services = (trip.services || []).map((s) => String(s).toUpperCase());
  const stop = { lat: trip.stopLat, lon: trip.stopLon };
  const candidates = board.departures
    .filter((d) => !d.cancelled && (!services.length || services.includes(d.service.toUpperCase())))
    .map((d) => ({ d, leave: leaveInfo(d, stop, settings) }))
    .filter(({ leave }) => leave.leaveInMin !== null && leave.leaveInMin >= 0);
  const next = candidates[0];
  if (!next) return null;
  const notifyBefore = trip.notifyBefore ?? 3;
  if (!force && next.leave.leaveInMin > notifyBefore) return null;
  const key = `trip:${trip.id}:${next.d.journeyId || next.d.scheduled}`;
  if (!force && alreadyNotified(key)) return null;

  const weather = await getWeather(homeKey(settings)).catch(() => null);
  const rain = weather?.flags?.rainSoon ? ' Rain on the way, take a jacket.' : '';
  const late = next.d.delayMin >= 2 ? ` Running ${next.d.delayMin} min late.` : next.d.delayMin <= -2 ? ` ${-next.d.delayMin} min early.` : '';
  const leaveText = next.leave.leaveInMin <= 0 ? 'Leave now' : `Leave in ${next.leave.leaveInMin} min`;
  const due = new Date(next.d.expected).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: config.timezone });
  const name = settings.name ? `${settings.name}, ` : '';
  const result = await notify({
    title: `${leaveText}: ${next.d.mode === 'tram' ? 'tram' : 'the ' + next.d.service}`,
    message: `${next.d.service} to ${next.d.destination}, due ${due} at ${board.name}${next.d.live ? ' (live)' : ''}.${late}${rain}`,
    tags: [next.d.mode === 'tram' ? 'tram' : 'bus'],
    priority: 4,
    speak: `${name}${leaveText.toLowerCase()} for the ${next.d.service}.${rain}`,
  });
  if (!force) markNotified(key);
  return { departure: next.d, leave: next.leave, result };
}

async function maybeDigest(settings, p) {
  const { dow, time } = settings.digest;
  if (p.dow !== dow || hmToMinutes(time) !== p.minutesOfDay) return;
  const key = `digest:${p.date}`;
  if (alreadyNotified(key)) return;
  markNotified(key);
  await sendDigest(settings);
}

export async function sendDigest(settings = getSettings()) {
  const picks = scoreEvents(filterEvents(allEvents(), { when: 'week' }), settings).slice(0, 5);
  const weather = await getWeather(homeKey(settings)).catch(() => null);
  const lines = picks.map((e) => {
    const when = new Date(e.start).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: config.timezone });
    return `• ${e.title} (${when}${e.venue ? `, ${e.venue}` : ''})`;
  });
  const d = weather?.daily;
  const outlook = d ? `\nNext few days: ${d.temperature_2m_max.slice(0, 3).map((t) => `${Math.round(t)}°`).join(' / ')}` : '';
  return notify({
    title: `Your Edinburgh week${settings.name ? `, ${settings.name}` : ''}`,
    message: (lines.length ? lines.join('\n') : 'Nothing matched your interests this week. Try adding a few more in Settings.') + outlook,
    tags: ['sparkles'],
    priority: 3,
    speak: false,
  });
}

export const homeKey = (settings) => {
  const h = settings.home || config.cityCentre;
  return `${(+h.lat).toFixed(3)},${(+h.lon).toFixed(3)}`;
};
