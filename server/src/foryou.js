// "For You": ranks upcoming events against the interests set in Settings,
// learns from thumbs up/down, and explains every pick. Optional: an
// OpenAI-compatible embeddings endpoint (e.g. Ollama on your own box) adds a
// semantic match, so your profile never leaves your network.

import { db, getSettings } from './db.js';
import { config } from './config.js';
import { fetchJson, warnOnce } from './http.js';

// A small built-in thesaurus so "space" also finds "planetarium", etc.
// Interests not listed here still work: they match literally.
export const SYNONYMS = {
  'electronic music': ['electronic', 'techno', 'house', 'ambient', 'idm', 'synth', 'modular', 'dj', 'drum and bass', 'dnb', 'jungle', 'rave', 'club night', 'downtempo', 'electronica', 'experimental'],
  music: ['gig', 'concert', 'live music', 'band', 'jazz', 'folk', 'orchestra', 'choir', 'open mic', 'session'],
  cycling: ['bike', 'bicycle', 'cyclist', 'bikepacking', 'gravel', 'velodrome', 'sportive', 'cycle'],
  running: ['run', 'parkrun', '5k', '10k', 'half marathon', 'jog', 'trail run'],
  vegetarian: ['vegan', 'veggie', 'plant-based', 'plant based'],
  food: ['street food', 'market', 'tasting', 'supper club', 'brunch', 'baking', 'cook', 'food'],
  space: ['astronomy', 'stargazing', 'planetarium', 'telescope', 'cosmos', 'planets', 'rocket', 'observatory', 'aurora'],
  science: ['lecture', 'talk', 'physics', 'biology', 'chemistry', 'stem', 'science', 'research', 'engineering'],
  tech: ['coding', 'hackathon', 'ai', 'developer', 'meetup', 'maker', 'electronics', 'linux', 'open source'],
  ai: ['artificial intelligence', 'machine learning', 'llm', 'data science'],
  photography: ['photo', 'photography', 'camera', 'exhibition', 'darkroom'],
  books: ['author', 'reading', 'book', 'literary', 'poetry', 'storytelling', 'library'],
  games: ['gaming', 'board games', 'video games', 'quiz', 'puzzle', 'escape room'],
  outdoors: ['hike', 'walk', 'hill', 'nature', 'wildlife', 'birdwatching', 'birds', 'park', 'garden'],
  art: ['gallery', 'exhibition', 'painting', 'sculpture', 'printmaking', 'craft'],
  comedy: ['stand-up', 'standup', 'improv', 'comedy'],
  film: ['cinema', 'screening', 'film', 'documentary'],
  wellbeing: ['yoga', 'meditation', 'pilates', 'mindfulness', 'sound bath'],
};

const STOP = new Set('the and for with from your you our are this that into will have has not but all can its out new free join day night event events edinburgh'.split(' '));

export function tokens(text) {
  return [...new Set(String(text).toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))];
}

function expandInterests(interests) {
  return interests.map((raw) => {
    const label = raw.trim();
    const key = label.toLowerCase();
    const extra = Object.entries(SYNONYMS)
      .filter(([k, list]) => key.includes(k) || k.includes(key) || list.includes(key))
      .flatMap(([k, list]) => [k, ...list]);
    return { label, terms: [...new Set([key, ...extra])] };
  });
}

const has = (hay, term) => new RegExp(`(^|[^a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i').test(hay);

function feedbackWeights() {
  const rows = db.prepare('SELECT vote, tokens, at FROM feedback').all();
  const w = new Map();
  const liked = [];
  for (const r of rows) {
    const age = (Date.now() - r.at) / 86400e3;
    const decay = Math.exp(-age / 90); // fades over a few months
    for (const t of JSON.parse(r.tokens)) w.set(t, (w.get(t) || 0) + r.vote * decay);
  }
  for (const r of db.prepare('SELECT title FROM feedback WHERE vote > 0 ORDER BY at DESC LIMIT 50').all()) liked.push(r.title);
  return { w, liked };
}

export function scoreEvents(events, settings = getSettings(), embeddingSims = new Map()) {
  const interests = expandInterests(settings.interests || []);
  const { w } = feedbackWeights();
  const votes = new Map(db.prepare('SELECT event_key, vote FROM feedback').all().map((r) => [r.event_key, r.vote]));
  const now = Date.now();

  return events
    .map((e) => {
      const title = e.title.toLowerCase();
      const cats = e.categories.join(' ').toLowerCase();
      const desc = (e.description || '').toLowerCase();
      let score = 0;
      let matched = false;
      const reasons = [];

      for (const i of interests) {
        let best = 0;
        let term = null;
        for (const t of i.terms) {
          const s = has(title, t) ? 3 : has(cats, t) ? 2.2 : has(desc, t) ? 1 : 0;
          if (s > best) [best, term] = [s, t];
        }
        if (best) {
          matched = true;
          score += best;
          reasons.push(term === i.label.toLowerCase() ? i.label : `${i.label} · ${term}`);
        }
      }

      // learned from your thumbs up/down
      let learned = 0;
      for (const t of tokens(`${e.title} ${e.categories.join(' ')}`)) learned += w.get(t) || 0;
      learned = Math.max(-4, Math.min(4, learned * 0.6));
      if (learned > 0.8) {
        matched = true;
        reasons.push('Like things you’ve liked');
      }
      score += learned;

      const sim = embeddingSims.get(e.key);
      if (sim) {
        score += Math.max(0, (sim - 0.45) * 10);
        if (sim > 0.6) {
          matched = true;
          reasons.push('Close match to your profile');
        }
      }

      if (e.walkMin != null) {
        if (e.walkMin <= 15) {
          score += 1.2;
          reasons.push(`${e.walkMin} min walk`);
        } else if (e.walkMin <= 30) score += 0.5;
        else if (e.walkMin > 70) score -= 0.8;
      }
      const hours = (Date.parse(e.start) - now) / 3600e3;
      if (hours >= 0 && hours < 48) score += 0.6;
      if (e.free) score += 0.3;
      if (e.kids && !settings.kidsFriendly) score -= 1.5;

      const vote = votes.get(e.key) || 0;
      if (vote < 0) score -= 100;
      // With no interests set yet, fall back to "soon and nearby".
      const relevant = matched || !interests.length;
      return { ...e, score: +score.toFixed(2), reasons: [...new Set(reasons)].slice(0, 4), vote, relevant };
    })
    .filter((e) => e.relevant && e.score > 0.5 && e.vote >= 0)
    .sort((a, b) => b.score - a.score);
}

export function recordFeedback(event, vote) {
  const v = Math.sign(+vote);
  if (!event?.key) return;
  if (v === 0) {
    db.prepare('DELETE FROM feedback WHERE event_key = ?').run(event.key);
    return;
  }
  db.prepare('INSERT OR REPLACE INTO feedback (event_key, vote, title, tokens, at) VALUES (?, ?, ?, ?, ?)').run(
    event.key,
    v,
    event.title,
    JSON.stringify(tokens(`${event.title} ${(event.categories || []).join(' ')}`)),
    Date.now(),
  );
}

// ---------------------------------------------------------------- optional local embeddings

async function embed(texts) {
  const res = await fetchJson(`${config.llm.baseUrl}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(config.llm.apiKey ? { Authorization: `Bearer ${config.llm.apiKey}` } : {}) },
    body: JSON.stringify({ model: config.llm.embedModel, input: texts }),
    timeoutMs: 60000,
  });
  return res.data.map((d) => d.embedding);
}

const cos = (a, b) => {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) [d, x, y] = [d + a[i] * b[i], x + a[i] ** 2, y + b[i] ** 2];
  return d / (Math.sqrt(x) * Math.sqrt(y) || 1);
};

export async function embeddingSimilarities(events, settings) {
  const sims = new Map();
  if (!config.llm.baseUrl || !settings.interests?.length) return sims;
  try {
    const get = db.prepare('SELECT vec FROM embeddings WHERE key = ?');
    const put = db.prepare('INSERT OR REPLACE INTO embeddings (key, vec) VALUES (?, ?)');
    const profileText = `Someone who enjoys: ${settings.interests.join(', ')}`;
    const [profile] = await embed([profileText]);
    const missing = events.filter((e) => !get.get(e.key)).slice(0, 64);
    if (missing.length) {
      const vecs = await embed(missing.map((e) => `${e.title}. ${e.categories.join(', ')}. ${(e.description || '').slice(0, 400)}`));
      missing.forEach((e, i) => put.run(e.key, JSON.stringify(vecs[i])));
    }
    for (const e of events) {
      const row = get.get(e.key);
      if (row) sims.set(e.key, cos(profile, JSON.parse(row.vec)));
    }
  } catch (e) {
    warnOnce('llm', `Embeddings unavailable (${e.message}); using keyword matching only.`);
  }
  return sims;
}
