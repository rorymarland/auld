// TownSpot public API (hyperlocal events). Published openly for machines in
// their /openapi.json. Their Terms allow personal, non-commercial use: keep
// Auld private, link every event back to TownSpot, and ask data@townspot.co
// before using it anywhere public or commercial.

import { config } from '../config.js';
import { fetchJson, warnOnce } from '../http.js';
import { record } from '../diag.js';

const T = config.townspot;
const INTERNAL = /^(daily|user-submitted|weekly|monthly|one-off|recurring)$/i;

let cache = { at: 0, events: [], neighbourhoods: [] };

export async function refreshTownspot() {
  if (!T.enabled) return cache;
  try {
    const url = `${T.base}/api/public/regions/${T.country}/${T.region}/events?when=next-30-days&limit=200`;
    const doc = await fetchJson(url, { timeoutMs: 30000 });
    const events = (doc.events || []).map(normalise).filter(Boolean);
    cache = {
      at: Date.now(),
      events,
      neighbourhoods: (doc.region?.towns || []).map((t) => ({ name: t.name, slug: t.slug })),
    };
    record('events (TownSpot)', true, { detail: { events: events.length } });
  } catch (e) {
    record('events (TownSpot)', false, { error: e.message });
    warnOnce('townspot', `TownSpot refresh failed: ${e.message}`);
  }
  return cache;
}

function normalise(e) {
  if (!e?.uuid || !e.title) return null;
  const cats = (e.categories || []).filter((c) => !INTERNAL.test(c));
  const lat = e.coordinates?.latitude ?? e.venue?.coordinates?.latitude ?? null;
  const lon = e.coordinates?.longitude ?? e.venue?.coordinates?.longitude ?? null;
  const priceText = e.price == null ? '' : String(e.price);
  const free = /\bfree\b/i.test(priceText) || cats.some((c) => /^free$/i.test(c)) || priceText === '0';
  const image = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(e.imageUrl || '') ? e.imageUrl : null; // some are profile links
  return {
    key: `ts:${e.uuid}`,
    source: 'TownSpot',
    title: e.title.trim(),
    description: (e.description || '').trim(),
    start: e.startTime || null,
    end: e.endTime || null,
    runFirst: e.run?.firstDay || null,
    runLast: e.run?.lastDay || null,
    timeLabel: e.timeLabel || null,
    venue: e.venue?.name || null,
    address: e.venue?.address || null,
    lat,
    lon,
    categories: cats.filter((c) => !/^free$/i.test(c)),
    price: priceText || null,
    free,
    kids: cats.some((c) => /kid|family|child/i.test(c)),
    url: e.url,
    image,
    festival: null,
  };
}

export const townspotState = () => cache;
