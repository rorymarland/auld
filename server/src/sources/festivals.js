// Edinburgh Festivals Listings API. Needs FESTIVALS_API_KEY and
// FESTIVALS_API_SECRET (free account at api.edinburghfestivalcity.com).
// Live Fringe data needs the Fringe's approval: set FESTIVALS_INCLUDE_FRINGE
// only once you have it. Data is credited as the licence asks.

import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { fetchJson, warnOnce } from '../http.js';
import { record } from '../diag.js';

const F = config.festivals;
const BASE = 'https://api.edinburghfestivalcity.com';
const FESTIVALS = ['jazz', 'book', 'international', 'tattoo', 'art', 'hogmanay', 'science', 'imaginate', 'film', 'mela', 'storytelling'];

export function signedPath(pathWithQuery, key = F.key, secret = F.secret) {
  const withKey = `${pathWithQuery}${pathWithQuery.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;
  const signature = createHmac('sha1', secret).update(withKey).digest('hex');
  return `${withKey}&signature=${signature}`;
}

let cache = { at: 0, events: [] };

const ymd = (d) => d.toISOString().slice(0, 10);

export async function refreshFestivals() {
  if (!F.key || !F.secret) return cache;
  const from = new Date();
  const to = new Date(Date.now() + 30 * 86400e3);
  const list = F.includeFringe ? [...FESTIVALS, 'fringe'] : FESTIVALS;
  const events = [];
  for (const festival of list) {
    for (let page = 0; page < 5; page++) {
      const q = `/events?festival=${festival}&date_from=${ymd(from)}%2000:00:00&date_to=${ymd(to)}%2023:59:59&size=100&from=${page * 100}`;
      try {
        const res = await fetchJson(BASE + signedPath(q), { headers: { Accept: 'application/json;ver=2.0' }, timeoutMs: 30000 });
        const batch = Array.isArray(res) ? res : [];
        events.push(...batch.map(normalise).filter(Boolean));
        if (batch.length < 100) break;
      } catch (e) {
        record('events (Festivals)', false, { error: `${festival}: ${e.message}` });
        warnOnce(`fest-${festival}`, `Festivals API (${festival}) failed: ${e.message}`);
        break;
      }
    }
  }
  cache = { at: Date.now(), events };
  record('events (Festivals)', true, { detail: { events: events.length } });
  return cache;
}

function normalise(e) {
  if (!e?.id || !e.title) return null;
  const now = Date.now();
  const perfs = (e.performances || [])
    .map((p) => ({ ...p, s: Date.parse(p.start), e: Date.parse(p.end) }))
    .filter((p) => !Number.isNaN(p.s))
    .sort((a, b) => a.s - b.s);
  const next = perfs.find((p) => (p.e || p.s) >= now) || perfs[0];
  if (!next) return null;
  const prices = perfs.map((p) => p.price).filter((x) => typeof x === 'number');
  const minPrice = prices.length ? Math.min(...prices) : null;
  const img = Object.values(e.images || {}).find((i) => i?.versions?.original?.url);
  const tags = [e.genre, ...(e.genre_tags ? String(e.genre_tags).split(',') : [])].map((t) => t && t.trim()).filter(Boolean);
  return {
    key: `fest:${e.id}`,
    source: 'Edinburgh Festivals',
    title: e.title.trim(),
    description: stripHtml(e.description_teaser || e.description || ''),
    start: new Date(next.s).toISOString(),
    end: next.e ? new Date(next.e).toISOString() : null,
    runFirst: perfs[0] ? new Date(perfs[0].s).toISOString().slice(0, 10) : null,
    runLast: perfs.length ? new Date(perfs.at(-1).s).toISOString().slice(0, 10) : null,
    timeLabel: perfs.length > 1 ? `${perfs.length} performances` : null,
    venue: e.venue?.name || null,
    address: [e.venue?.address, e.venue?.post_code].filter(Boolean).join(', ') || null,
    lat: e.latitude ?? e.venue?.position?.lat ?? null,
    lon: e.longitude ?? e.venue?.position?.lon ?? null,
    categories: [...new Set(tags)].slice(0, 6),
    price: minPrice === null ? next.price_string || null : minPrice === 0 ? 'Free' : `From £${minPrice}`,
    free: minPrice === 0,
    kids: tags.some((t) => /child|family|kids/i.test(t)) || e.festival_id === 'imaginate',
    url: e.website || null,
    image: img?.versions?.original?.url?.replace(/^\/\//, 'https://') || null,
    festival: e.festival_id || e.festival || null,
  };
}

function stripHtml(s) {
  return String(s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export const festivalsState = () => cache;
