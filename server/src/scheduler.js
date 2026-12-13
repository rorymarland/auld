// The weekly digest.

import { config } from './config.js';
import { getSettings, alreadyNotified, markNotified } from './db.js';
import { notify, channels } from './notify.js';
import { localParts, hmToMinutes } from './time.js';
import { getWeather } from './sources/city.js';
import { allEvents, filterEvents } from './events.js';
import { scoreEvents } from './foryou.js';

export function startScheduler() {
  setInterval(tick, 30_000);
  setTimeout(tick, 5000);
}

async function tick() {
  const ch = channels();
  if (!Object.values(ch).some(Boolean)) return;
  const settings = getSettings();
  if (settings.digest?.enabled) await maybeDigest(settings, localParts());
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
