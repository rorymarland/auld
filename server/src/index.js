import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { basicAuth } from 'hono/basic-auth';
import { streamSSE } from 'hono/streaming';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

import { config, sourcesSummary } from './config.js';
import { getSettings, saveSettings, listTrips, saveTrip, deleteTrip } from './db.js';
import { subscribe, clientCount } from './hub.js';
import { diagnostics } from './diag.js';
import { db } from './db.js';
import { trackerState } from './sources/tracker.js';
import { startRoutes, routesPayload, refreshRoutes } from './sources/routes.js';
import { compress } from 'hono/compress';
import { startTiles, serveTiles, tilesState, buildTiles } from './sources/tiles.js';
import { startTransit, vehicleState, getStops, getDepartures, nearbyStops, replay, pulse, ghosts, isDemo, recentTrails } from './transit.js';
import { startEvents, allEvents, filterEvents, categoryCounts, eventsMeta } from './events.js';
import { scoreEvents, recordFeedback, embeddingSimilarities, SYNONYMS } from './foryou.js';
import { annotateBoard } from './planner.js';
import { startScheduler, checkTrip, sendDigest, homeKey } from './scheduler.js';
import { notify, channels } from './notify.js';
import { getWeather, getAir, getRivers, getHeritage, heritageKey, getRadar } from './sources/city.js';

const app = new Hono();

app.get('/api/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));

// big, cacheable JSON gets gzipped (never the live stream)
for (const p of ['/api/routes', '/api/stops', '/api/replay', '/api/events', '/api/foryou', '/api/recent']) app.use(p, compress());

if (config.appPassword) {
  app.use('*', basicAuth({ username: 'auld', password: config.appPassword, realm: 'Auld' }));
}

app.onError((err, c) => {
  console.error('[auld]', c.req.path, err.message);
  return c.json({ error: 'Something went wrong fetching that. Try again in a moment.' }, 502);
});

// ---------------------------------------------------------------- status and settings

app.get('/api/status', (c) =>
  c.json({ sources: sourcesSummary(), demo: isDemo(), channels: channels(), events: eventsMeta(), clients: clientCount(), vehicles: vehicleState().vehicles.length }),
);

app.get('/api/diagnostics', (c) => {
  const v = vehicleState();
  const count = (sql) => db.prepare(sql).get()?.n ?? 0;
  return c.json({
    ...diagnostics(),
    sources: diagnostics().sources,
    mode: sourcesSummary(),
    vehicles: { count: v.vehicles.length, lastPoll: v.updated || null, pollEveryS: v.interval, error: v.error, demo: v.demo, rateLimitedUntil: trackerState().backoffUntil },
    storage: { replayPositions: count('SELECT COUNT(*) AS n FROM positions'), pulseBuckets: count('SELECT COUNT(*) AS n FROM pulse'), feedback: count('SELECT COUNT(*) AS n FROM feedback'), trips: count('SELECT COUNT(*) AS n FROM trips') },
    clients: clientCount(),
    node: process.version,
    memoryMb: Math.round(process.memoryUsage().rss / 1e6),
  });
});

app.get('/api/settings', (c) => c.json(getSettings()));
app.put('/api/settings', async (c) => c.json(saveSettings(await c.req.json())));
app.get('/api/interest-suggestions', (c) => c.json(Object.keys(SYNONYMS)));

// ---------------------------------------------------------------- live stream

app.get('/api/stream', (c) => {
  // stop reverse proxies (nginx, NPM, Traefik) from buffering the live stream
  c.header('X-Accel-Buffering', 'no');
  c.header('Cache-Control', 'no-cache, no-transform');
  return streamSSE(c, async (stream) => {
    let open = true;
    const unsubscribe = subscribe((type, data) => {
      if (open) stream.writeSSE({ event: type, data: JSON.stringify(data) }).catch(() => (open = false));
    });
    stream.onAbort(() => {
      open = false;
      unsubscribe();
    });
    while (open) {
      await stream.sleep(25000);
      if (open) await stream.writeSSE({ event: 'ping', data: String(Date.now()) }).catch(() => (open = false));
    }
    unsubscribe();
  });
});

// ---------------------------------------------------------------- transit

app.get('/api/vehicles', (c) => c.json(vehicleState()));
app.get('/api/stops', async (c) => c.json(await getStops()));
app.get('/api/stops/near', async (c) => {
  const s = getSettings();
  const lat = +c.req.query('lat') || s.home?.lat || config.cityCentre.lat;
  const lon = +c.req.query('lon') || s.home?.lon || config.cityCentre.lon;
  return c.json(await nearbyStops({ lat, lon }, +c.req.query('r') || 600));
});
app.get('/api/stops/:code/departures', async (c) => {
  const code = c.req.param('code');
  const stop = (await getStops()).find((s) => s.code === code);
  const board = await getDepartures(code);
  return c.json(annotateBoard({ ...board, lat: stop?.lat, lon: stop?.lon }, stop, getSettings()));
});
app.get('/api/recent', (c) => c.json(recentTrails()));
app.get('/api/routes', (c) => c.json(routesPayload()));
app.get('/api/tiles', (c) => c.json(tilesState()));
app.post('/api/tiles/rebuild', (c) => {
  buildTiles();
  return c.json({ ok: true, building: true });
});
app.on(['GET', 'HEAD'], '/tiles/edinburgh.pmtiles', (c) => serveTiles(c));
app.post('/api/routes/refresh', async (c) => {
  await refreshRoutes({ force: true });
  return c.json({ ok: true, services: Object.keys(routesPayload().services).length });
});
app.get('/api/ghosts', async (c) => c.json(await ghosts()));
app.get('/api/replay', (c) => c.json(replay(+c.req.query('hours') || 3)));
app.get('/api/pulse', (c) => c.json(pulse(+c.req.query('hours') || 24)));

// ---------------------------------------------------------------- events and For You

app.get('/api/events', (c) => {
  const q = c.req.query();
  const base = filterEvents(allEvents(), { ...q, categories: '' });
  const events = filterEvents(base, q);
  return c.json({ events: events.slice(0, +q.limit || 300), total: events.length, categories: categoryCounts(base), meta: eventsMeta() });
});

app.get('/api/foryou', async (c) => {
  const settings = getSettings();
  const pool = filterEvents(allEvents(), { when: c.req.query('when') || 'month' });
  const sims = await embeddingSimilarities(pool, settings);
  const picks = scoreEvents(pool, settings, sims);
  return c.json({ name: settings.name, interests: settings.interests, picks: picks.slice(0, 40), total: pool.length });
});

app.post('/api/feedback', async (c) => {
  const { key, vote } = await c.req.json();
  const event = allEvents().find((e) => e.key === key);
  if (!event) return c.json({ error: 'Unknown event' }, 404);
  recordFeedback(event, vote);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- city

const cityKey = () => homeKey(getSettings());
app.get('/api/city', async (c) => {
  const [weather, air, rivers] = await Promise.allSettled([getWeather(cityKey()), getAir(cityKey()), getRivers('all')]);
  const v = (r) => (r.status === 'fulfilled' ? r.value : null);
  return c.json({ weather: v(weather), air: v(air), rivers: v(rivers), pulse: pulse(24) });
});
app.get('/api/radar', async (c) => c.json(await getRadar('latest')));
app.get('/api/heritage', async (c) => {
  const key = heritageKey(c.req.query('bbox') || '');
  return c.json(key ? await getHeritage(key) : []);
});

// ---------------------------------------------------------------- trips and notifications

app.get('/api/trips', (c) => c.json(listTrips()));
app.post('/api/trips', async (c) => c.json(saveTrip(cleanTrip(await c.req.json()))));
app.put('/api/trips/:id', async (c) => c.json(saveTrip({ ...cleanTrip(await c.req.json()), id: +c.req.param('id') })));
app.delete('/api/trips/:id', (c) => {
  deleteTrip(+c.req.param('id'));
  return c.json({ ok: true });
});
app.post('/api/trips/:id/test', async (c) => {
  const trip = listTrips().find((t) => t.id === +c.req.param('id'));
  if (!trip) return c.json({ error: 'Unknown trip' }, 404);
  return c.json((await checkTrip(trip, getSettings(), { force: true })) || { message: 'No upcoming departures you could still catch.' });
});
app.post('/api/notify/test', async (c) =>
  c.json(await notify({ title: 'Auld says hello', message: 'Notifications are working. Haste ye back!', tags: ['castle'], speak: 'Auld is connected.' })),
);
app.post('/api/digest/test', async (c) => c.json(await sendDigest()));

function cleanTrip(t) {
  return {
    name: String(t.name || 'Trip').slice(0, 40),
    stopCode: String(t.stopCode || ''),
    stopName: String(t.stopName || '').slice(0, 80),
    stopLat: +t.stopLat || null,
    stopLon: +t.stopLon || null,
    services: (t.services || []).map(String).slice(0, 10),
    days: (t.days || []).map(Number).filter((d) => d >= 1 && d <= 7),
    windowStart: /^\d{2}:\d{2}$/.test(t.windowStart) ? t.windowStart : '07:00',
    windowEnd: /^\d{2}:\d{2}$/.test(t.windowEnd) ? t.windowEnd : '09:00',
    notifyBefore: Math.min(30, Math.max(0, +t.notifyBefore || 3)),
    enabled: t.enabled !== false,
  };
}

// ---------------------------------------------------------------- web app

const webRoot = resolve(config.webDir);
if (existsSync(webRoot)) {
  app.use('/*', serveStatic({ root: relative(process.cwd(), webRoot) || '.' }));
  const indexFile = join(webRoot, 'index.html');
  let index = { mtime: 0, html: '' };
  const indexHtml = () => {
    const m = statSync(indexFile).mtimeMs;
    if (m !== index.mtime) index = { mtime: m, html: readFileSync(indexFile, 'utf8') };
    return index.html;
  };
  app.get('*', (c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'Not found' }, 404) : c.html(indexHtml())));
} else {
  app.get('/', (c) => c.text('Auld API is running. Build the web app (npm run build in web/) to see the interface.'));
}

// ---------------------------------------------------------------- go

startRoutes();
startTiles();
startTransit();
startEvents();
startScheduler();

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  const s = sourcesSummary();
  console.log(`[auld] listening on :${port} · buses: ${s.tracker} · festivals: ${s.festivals} · notifications: ntfy ${s.ntfy}, HA ${s.homeAssistant}`);
});
