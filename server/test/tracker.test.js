// Travel Tracker client against recorded-style responses, network mocked.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'auld-tracker-'));
process.env.TRACKER_API_KEY = 'test-key';
process.env.TRACKER_OPERATORS = 'LOTH,EDTR';
process.env.TZ = 'Europe/London';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (f) => readFileSync(join(here, 'fixtures', f), 'utf8');

let routes = {};
let seen = [];
globalThis.fetch = async (url, opts) => {
  seen.push({ url: String(url), headers: opts?.headers || {} });
  for (const [pattern, reply] of Object.entries(routes)) {
    if (String(url).includes(pattern)) {
      const r = typeof reply === 'function' ? reply() : reply;
      return new Response(r.body, { status: r.status || 200, headers: r.headers || {} });
    }
  }
  return new Response('not found', { status: 404 });
};

const tracker = await import('../src/sources/tracker.js');
const { diagnostics } = await import('../src/diag.js');

beforeEach(() => {
  seen = [];
  routes = {};
  tracker._test.resetBackoff();
  tracker._test.forget();
});

test('vehicles: normalised, de-duplicated, null-island dropped, key sent as header', async () => {
  routes = { 'operator=LOTH': { body: fixture('vehicles-loth.json') }, 'operator=EDTR': { body: '[]' } };
  const v = await tracker.fetchVehicles();
  assert.equal(v.length, 2);
  const bus = v.find((x) => x.fleet === '1101');
  assert.equal(bus.service, '23');
  assert.equal(bus.mode, 'bus');
  assert.equal(bus.delayS, 95);
  assert.equal(bus.block, 'B2304');
  assert.ok(Math.abs(bus.lat - 55.94312) < 1e-9);
  assert.equal(seen[0].headers['Ocp-Apim-Subscription-Key'], 'test-key');
  assert.ok(!seen[0].url.includes('test-key'), 'key never in the URL');
});

test('vehicles: a rejected operator code is skipped, the rest still load', async () => {
  routes = { 'operator=LOTH': { body: fixture('vehicles-loth.json') }, 'operator=EDTR': { status: 400, body: '{"error":"bad operator"}' } };
  const v = await tracker.fetchVehicles();
  assert.equal(v.length, 2);
  const d = diagnostics().sources.find((s) => s.name === 'tracker:vehicles');
  assert.match(d.detail['operator EDTR'], /rejected/);
});

test('rate limiting: 429 pauses further calls instead of hammering the API', async () => {
  routes = { StopEvents: { status: 429, body: 'slow down', headers: { 'Retry-After': '45' } } };
  await assert.rejects(tracker.getDepartures('A1'));
  const before = seen.length;
  await assert.rejects(tracker.getDepartures('A2'), tracker.RateLimited);
  assert.equal(seen.length, before, 'no request while backing off');
  assert.ok(tracker.trackerState().backoffUntil > Date.now() + 40e3);
});

test('stops: coordinates required, NaPTAN kept', async () => {
  routes = { GetActiveStops: { body: fixture('stops.json') } };
  const stops = await tracker.getStops();
  assert.equal(stops.length, 2);
  assert.equal(stops[1].name, 'Tollcross');
  assert.equal(stops[0].sms, '36232573');
});

test('timetable: trips with blocks and stop times', async () => {
  routes = { GetServiceTimetable: { body: fixture('timetable-23.json') } };
  const trips = await tracker.getTimetable('23|LOTH');
  assert.equal(trips.length, 2);
  assert.equal(trips[0].block, 'B2304');
  assert.deepEqual(trips[1].events.map((e) => e.time), ['13:15', '13:25']);
});

test('trams recognised by operator or service name', () => {
  assert.equal(tracker.isTram('EDTR', 'X'), true);
  assert.equal(tracker.isTram('LOTH', 'T50'), true);
  assert.equal(tracker.isTram('LOTH', '23'), false);
});
