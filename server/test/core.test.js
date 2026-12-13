import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'auld-test-'));
process.env.TZ = 'Europe/London';

const { haversine, walkMinutes, alongPath } = await import('../src/geo.js');
const { localHmToDate, parseStamp } = await import('../src/time.js');
const { leaveInfo } = await import('../src/planner.js');
const { scoreEvents } = await import('../src/foryou.js');
const { signedPath } = await import('../src/sources/festivals.js');
const { daqiIndex } = await import('../src/sources/city.js');
const { _test } = await import('../src/sources/tracker.js');
const { demoDepartures, demoVehicles } = await import('../src/sources/demo.js');
const { filterEvents } = await import('../src/events.js');

test('haversine: Waverley to Haymarket is about 1.9 km', () => {
  const d = haversine({ lat: 55.9521, lon: -3.1897 }, { lat: 55.9458, lon: -3.2184 });
  assert.ok(d > 1800 && d < 2000, `got ${d}`);
});

test('walk minutes include a detour factor', () => {
  const m = walkMinutes({ lat: 55.9521, lon: -3.1897 }, { lat: 55.9458, lon: -3.2184 }, 4.8);
  assert.ok(m >= 28 && m <= 33, `got ${m}`);
});

test('alongPath endpoints', () => {
  const pts = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }];
  assert.equal(alongPath(pts, 0).lon, 0);
  assert.ok(Math.abs(alongPath(pts, 1).lon - 1) < 1e-9);
  assert.ok(Math.abs(alongPath(pts, 0.5).lon - 0.5) < 1e-9);
});

test('local HH:MM picks the nearest day across midnight', () => {
  const now = new Date('2026-12-12T23:50:00Z'); // 23:50 in Edinburgh (GMT)
  assert.equal(localHmToDate('00:10', now).toISOString(), '2026-12-13T00:10:00.000Z');
  assert.equal(localHmToDate('23:40', now).toISOString(), '2026-12-12T23:40:00.000Z');
});

test('local HH:MM respects British Summer Time', () => {
  const now = new Date('2026-07-01T12:00:00Z'); // 13:00 BST
  assert.equal(localHmToDate('13:30', now).toISOString(), '2026-07-01T12:30:00.000Z');
  assert.equal(parseStamp('2026-07-01T13:30:00', now).toISOString(), '2026-07-01T12:30:00.000Z');
});

test('StopEvents: integer countdown and HH:MM both become times', () => {
  const now = new Date('2026-10-31T16:51:18Z');
  const board = _test.normaliseStopEvents(
    {
      atcocode: '6200206470',
      name: 'Princes Street (Scott Mon.)',
      events: [
        { operator: 'LOTH', publicservicename: '31', destination: 'Rosewell', scheduledeparturetime: '17:00', departuretime: 450, journey: { id: 'a' } },
        { operator: 'LOTH', publicservicename: '31', destination: 'Bonnyrigg', scheduledeparturetime: '17:15', departuretime: '17:16', journey: { id: 'b' } },
        { operator: 'LOTH', publicservicename: '37', destination: 'Penicuik', scheduledeparturetime: '17:20', departuretime: null, journey: { id: 'c' } },
      ],
    },
    now,
  );
  assert.equal(board.departures[0].minutes, 8);
  assert.equal(board.departures[0].live, true);
  assert.equal(board.departures[1].delayMin, 1);
  assert.equal(board.departures[2].live, false);
  assert.equal(board.departures[2].minutes, 29);
});

test('leave time: walk + buffer before the bus', () => {
  const now = Date.parse('2026-12-12T08:00:00Z');
  const settings = { home: { lat: 55.9521, lon: -3.1897 }, walkSpeedKmh: 4.8, bufferMin: 2 };
  const stop = { lat: 55.953, lon: -3.1897 }; // ~100 m away
  const info = leaveInfo({ expected: '2026-12-12T08:10:00Z' }, stop, settings, now);
  assert.equal(info.walkMin, 2);
  assert.equal(info.leaveInMin, 6);
  assert.equal(info.state, 'later');
  assert.equal(leaveInfo({ expected: '2026-12-12T08:03:00Z' }, stop, settings, now).state, 'missed');
});

test('For You ranks matching interests and explains why', () => {
  const base = { description: '', categories: [], start: new Date(Date.now() + 86400e3).toISOString(), walkMin: 10, free: false, kids: false };
  const events = [
    { ...base, key: 'a', title: 'Modular synth jam night', categories: ['Music'] },
    { ...base, key: 'b', title: 'Knitting circle', categories: ['Craft'] },
    { ...base, key: 'c', title: 'Planetarium show for grown-ups', categories: ['Science'] },
  ];
  const picks = scoreEvents(events, { interests: ['Electronic music', 'Space'], kidsFriendly: false });
  assert.deepEqual(picks.map((p) => p.key), ['a', 'c']);
  assert.ok(picks[0].reasons.some((r) => r.startsWith('Electronic music')));
});

test('festivals signature matches the documented example shape', () => {
  const p = signedPath('/events?festival=jazz', '12345678', 'secret');
  assert.match(p, /^\/events\?festival=jazz&key=12345678&signature=[0-9a-f]{40}$/);
});

test('DAQI bands', () => {
  assert.equal(daqiIndex('pm2_5', 5), 1);
  assert.equal(daqiIndex('nitrogen_dioxide', 150), 3);
  assert.equal(daqiIndex('ozone', 500), 10);
});

test('demo mode: vehicles move and departures are sensible', () => {
  const a = demoVehicles(Date.now());
  const b = demoVehicles(Date.now() + 20000);
  assert.ok(a.length > 50);
  assert.ok(a.some((v, i) => v.lat !== b[i].lat));
  const board = demoDepartures('DEMO100');
  assert.ok(board.departures.length > 0);
  assert.ok(board.departures.every((d) => d.destination !== board.name));
});

test('event filters: free, text and walking distance', () => {
  const soon = new Date(Date.now() + 3600e3).toISOString();
  const ev = [
    { key: '1', title: 'Free jazz', description: '', venue: 'Leith', categories: ['Music'], start: soon, free: true, walkMin: 10 },
    { key: '2', title: 'Paid opera', description: '', venue: 'Usher Hall', categories: ['Music'], start: soon, free: false, walkMin: 50 },
  ];
  assert.equal(filterEvents(ev, { free: 'true' }).length, 1);
  assert.equal(filterEvents(ev, { q: 'opera' })[0].key, '2');
  assert.equal(filterEvents(ev, { walk: '20' }).length, 1);
});

test('bunching: same service, same way, close together', async () => {
  const { findBunches } = await import('../src/transit.js');
  const v = (id, service, lat, heading, direction = null) => ({ id, service, lat, lon: -3.19, heading, direction, mode: 'bus' });
  const b = findBunches([v('a', '23', 55.94, 0), v('b', '23', 55.9415, 5), v('c', '23', 55.9416, 180), v('d', '24', 55.9401, 0)]);
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].a, b[0].b], ['a', 'b']);
});
